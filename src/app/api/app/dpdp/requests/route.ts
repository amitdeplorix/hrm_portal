import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const dsrCreateSchema = z.object({
  requestType: z.enum(["EXPORT", "ERASURE"]),
  employeeId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const parsed = await parseJsonBody(req, dsrCreateSchema);
  if (!parsed.ok) return parsed.response;

  const targetEmp = parsed.data.employeeId || session.employeeId;
  if (!targetEmp) {
    return NextResponse.json({ error: "Employee ID required" }, { status: 400 });
  }
  if (targetEmp !== session.employeeId && session.role !== "SUPER_ADMIN" && session.role !== "HR_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const id = newId("dsr");
  db.prepare(
    `INSERT INTO data_requests (id, tenant_id, employee_id, requested_by_user_id, request_type, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'OPEN', ?)`
  ).run(id, session.tenantId, targetEmp, session.userId, parsed.data.requestType, new Date().toISOString());

  writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: `DPDP_REQUEST_${parsed.data.requestType}`,
    entityType: "data_request",
    entityId: id,
    after: { employeeId: targetEmp, requestType: parsed.data.requestType },
  });

  return NextResponse.json({ ok: true, id }, { status: 201 });
}

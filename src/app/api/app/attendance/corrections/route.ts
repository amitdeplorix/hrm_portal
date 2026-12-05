import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const correctionSchema = z.object({
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  requestedCheckIn: z.string().regex(/^\d{2}:\d{2}$/),
  requestedCheckOut: z.string().regex(/^\d{2}:\d{2}$/),
  reason: z.string().min(5).max(500),
});

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession("ATTENDANCE_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  if (!session.employeeId) {
    return NextResponse.json({ error: "No employee record linked" }, { status: 400 });
  }

  const parsed = await parseJsonBody(req, correctionSchema);
  if (!parsed.ok) return parsed.response;

  const db = await getDb();
  const id = newId("corr");
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO attendance_corrections (
      id, tenant_id, employee_id, work_date, requested_check_in, requested_check_out, reason, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
    id,
    session.tenantId,
    session.employeeId,
    parsed.data.workDate,
    parsed.data.requestedCheckIn,
    parsed.data.requestedCheckOut,
    parsed.data.reason.trim(),
    now
  );

  await writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "ATTENDANCE_CORRECTION_SUBMITTED",
    entityType: "attendance_correction",
    entityId: id,
    after: parsed.data,
  });

  return NextResponse.json({ ok: true, id }, { status: 201 });
}

import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { guardMutationOrigin } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { getClientIp } from "@/lib/security/rate-limit";
import { writeAuditLog } from "@/lib/security/audit";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const originErr = guardMutationOrigin(req);
  if (originErr) return originErr;

  const auth = await requireTenantSession("POLICY_READ");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  if (!session.employeeId) {
    return NextResponse.json({ error: "No employee profile linked" }, { status: 400 });
  }

  const db = await getDb();
  const policy = await db.get<{ id: string; title: string; version: string }>(
    `SELECT id, title, version FROM policies WHERE id = ? AND tenant_id = ?`,
    id,
    session.tenantId
  );
  if (!policy) {
    return NextResponse.json({ error: "Policy not found" }, { status: 404 });
  }

  const existing = await db.get(
    `SELECT id FROM policy_acknowledgements WHERE tenant_id = ? AND policy_id = ? AND employee_id = ?`,
    session.tenantId,
    id,
    session.employeeId
  );

  if (!existing) {
    const ackId = newId("pack");
    const ip = getClientIp(req.headers);
    await db.run(
      `INSERT INTO policy_acknowledgements (id, tenant_id, policy_id, employee_id, acknowledged_at, ip_address)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ackId,
      session.tenantId,
      id,
      session.employeeId,
      new Date().toISOString(),
      ip
    );

    await writeAuditLog({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "POLICY_ACKNOWLEDGED",
      entityType: "policy_acknowledgement",
      entityId: ackId,
      after: { policyId: id, version: policy.version },
      ipAddress: ip,
    });
  }

  return NextResponse.json({ ok: true });
}

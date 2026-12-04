import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import { writeAuditLog } from "@/lib/security/audit";

const settingsPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("UPDATE_COMPANY"),
    name: z.string().min(2).max(160).optional(),
    legalName: z.string().min(2).max(160).optional(),
    city: z.string().min(2).max(80).optional(),
    setupStep: z.number().int().min(1).max(12).optional(),
    setupCompleted: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("DECIDE_IMPERSONATION"),
    impersonationId: z.string().min(2),
    decision: z.enum(["APPROVED", "REVOKED"]),
  }),
]);

export async function GET() {
  ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const db = getDb();

  const tenant = db
    .prepare(
      `SELECT t.*, sp.name AS plan_name, sp.code AS plan_code
       FROM tenants t
       JOIN subscription_plans sp ON sp.id = t.plan_id
       WHERE t.id = ?`
    )
    .get(session.tenantId);

  const shifts = db
    .prepare(`SELECT * FROM shifts WHERE tenant_id = ? ORDER BY is_default DESC`)
    .all(session.tenantId);

  const departments = db
    .prepare(`SELECT * FROM departments WHERE tenant_id = ? ORDER BY name ASC`)
    .all(session.tenantId);

  const impersonationRequests = hasPermission(session.role, "SETTINGS_ADMIN")
    ? db
        .prepare(
          `SELECT sis.*, u.email AS platform_email
           FROM support_impersonation_sessions sis
           JOIN users u ON u.id = sis.platform_user_id
           WHERE sis.target_tenant_id = ? ORDER BY sis.created_at DESC LIMIT 10`
        )
        .all(session.tenantId)
    : [];

  return NextResponse.json({
    canEditSettings: hasPermission(session.role, "SETTINGS_ADMIN"),
    tenant,
    shifts,
    departments,
    impersonationRequests,
  });
}

export async function PATCH(req: NextRequest) {
  ensureSeeded();
  const auth = await requireTenantSession("SETTINGS_ADMIN");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const parsed = await parseJsonBody(req, settingsPatchSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const data = parsed.data;

  if (data.action === "UPDATE_COMPANY") {
    db.prepare(
      `UPDATE tenants
       SET name = COALESCE(?, name),
           legal_name = COALESCE(?, legal_name),
           city = COALESCE(?, city),
           setup_step = COALESCE(?, setup_step),
           setup_completed = COALESCE(?, setup_completed)
       WHERE id = ?`
    ).run(
      data.name ?? null,
      data.legalName ?? null,
      data.city ?? null,
      data.setupStep ?? null,
      data.setupCompleted !== undefined ? (data.setupCompleted ? 1 : 0) : null,
      session.tenantId
    );

    writeAuditLog({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "TENANT_SETTINGS_UPDATED",
      entityType: "tenant",
      entityId: session.tenantId,
      after: data,
    });

    return NextResponse.json({ ok: true });
  }

  // Decide support impersonation request (customer-approved access)
  const imp = db
    .prepare(`SELECT * FROM support_impersonation_sessions WHERE id = ? AND target_tenant_id = ?`)
    .get(data.impersonationId, session.tenantId) as
    | { id: string; status: string }
    | undefined;
  if (!imp) {
    return NextResponse.json({ error: "Impersonation request not found" }, { status: 404 });
  }

  db.prepare(
    `UPDATE support_impersonation_sessions
     SET status = ?, approved_by_user_id = ?
     WHERE id = ? AND target_tenant_id = ?`
  ).run(data.decision, session.userId, data.impersonationId, session.tenantId);

  writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: `SUPPORT_IMPERSONATION_${data.decision}`,
    entityType: "support_impersonation_session",
    entityId: data.impersonationId,
  });

  return NextResponse.json({ ok: true, status: data.decision });
}

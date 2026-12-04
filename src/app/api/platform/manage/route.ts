import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import {
  attachSessionCookie,
  createUserSession,
  requirePlatformSession,
} from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const manageSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("UPDATE_TENANT"),
    tenantId: z.string().min(2),
    status: z.enum(["TRIAL", "ACTIVE", "SUSPENDED"]).optional(),
    planId: z.string().optional(),
    seatLimit: z.number().int().min(1).max(10000).optional(),
  }),
  z.object({
    action: z.literal("UPDATE_LEAD"),
    leadId: z.string().min(2),
    status: z.enum(["NEW", "CONTACTED", "DEMO_BOOKED", "TRIAL", "WON", "LOST"]),
  }),
  z.object({
    action: z.literal("CREATE_PLAN"),
    code: z.string().min(2).max(30),
    name: z.string().min(2).max(60),
    pricePerSeatInr: z.number().int().min(0).max(10000),
    baseFeeInr: z.number().int().min(0).max(100000),
    maxSeats: z.number().int().min(1).max(10000),
  }),
  z.object({
    action: z.literal("REQUEST_IMPERSONATION"),
    tenantId: z.string().min(2),
    reason: z.string().min(5).max(300),
  }),
  z.object({
    action: z.literal("ENTER_IMPERSONATION"),
    impersonationId: z.string().min(2),
  }),
]);

export async function POST(req: NextRequest) {
  ensureSeeded();
  const auth = await requirePlatformSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const parsed = await parseJsonBody(req, manageSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const data = parsed.data;

  if (data.action === "UPDATE_TENANT") {
    const existing = db.prepare(`SELECT id, status, plan_id, seat_limit FROM tenants WHERE id = ?`).get(data.tenantId);
    if (!existing) return NextResponse.json({ error: "Tenant not found" }, { status: 404 });

    db.prepare(
      `UPDATE tenants
       SET status = COALESCE(?, status),
           plan_id = COALESCE(?, plan_id),
           seat_limit = COALESCE(?, seat_limit)
       WHERE id = ?`
    ).run(data.status ?? null, data.planId ?? null, data.seatLimit ?? null, data.tenantId);

    writeAuditLog({
      tenantId: data.tenantId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "PLATFORM_TENANT_UPDATED",
      entityType: "tenant",
      entityId: data.tenantId,
      before: existing,
      after: data,
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "UPDATE_LEAD") {
    db.prepare(`UPDATE leads SET status = ? WHERE id = ?`).run(data.status, data.leadId);
    return NextResponse.json({ ok: true });
  }

  if (data.action === "CREATE_PLAN") {
    const id = newId("plan");
    db.prepare(
      `INSERT INTO subscription_plans (id, code, name, price_per_seat_inr, base_fee_inr, max_seats, trial_days, features_json, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 14, '["Core HR","Attendance","Payroll"]', 1, ?)`
    ).run(id, data.code.toUpperCase(), data.name, data.pricePerSeatInr, data.baseFeeInr, data.maxSeats, new Date().toISOString());
    return NextResponse.json({ ok: true, id }, { status: 201 });
  }

  if (data.action === "REQUEST_IMPERSONATION") {
    const id = newId("imp");
    const now = new Date();
    const expires = new Date(now.getTime() + 3600 * 1000).toISOString(); // 1 hour window
    db.prepare(
      `INSERT INTO support_impersonation_sessions (id, platform_user_id, target_tenant_id, reason, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, 'PENDING', ?, ?)`
    ).run(id, session.userId, data.tenantId, data.reason.trim(), expires, now.toISOString());

    writeAuditLog({
      tenantId: data.tenantId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "SUPPORT_IMPERSONATION_REQUESTED",
      entityType: "support_impersonation_session",
      entityId: id,
      reason: data.reason,
    });
    return NextResponse.json({ ok: true, id, status: "PENDING" }, { status: 201 });
  }

  // ENTER_IMPERSONATION — strictly requires customer-approved APPROVED status
  const imp = db
    .prepare(
      `SELECT * FROM support_impersonation_sessions
       WHERE id = ? AND platform_user_id = ?`
    )
    .get(data.impersonationId, session.userId) as
    | { id: string; target_tenant_id: string; status: string; expires_at: string }
    | undefined;

  if (!imp || imp.status !== "APPROVED" || Date.now() > Date.parse(imp.expires_at)) {
    return NextResponse.json(
      { error: "Support impersonation requires active customer Super Admin approval" },
      { status: 403 }
    );
  }

  const { rawToken, expiresAt } = createUserSession({
    userId: session.userId,
    tenantId: imp.target_tenant_id,
    impersonationSessionId: imp.id,
  });

  writeAuditLog({
    tenantId: imp.target_tenant_id,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "SUPPORT_IMPERSONATION_ENTERED",
    entityType: "support_impersonation_session",
    entityId: imp.id,
  });

  const res = NextResponse.json({ ok: true, redirectTo: "/app/hr" });
  attachSessionCookie(res, rawToken, expiresAt);
  return res;
}

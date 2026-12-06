import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { verifyPassword } from "@/lib/security/crypto";
import { attachSessionCookie, createUserSession } from "@/lib/security/auth";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { writeAuditLog } from "@/lib/security/audit";

const loginSchema = z.object({
  email: z.string().min(2).max(200),
  password: z.string().min(1).max(200),
});

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const ip = getClientIp(req.headers);
  const parsed = await parseJsonBody(req, loginSchema);
  if (!parsed.ok) return parsed.response;

  const identifier = parsed.data.email.trim();
  const rl = checkRateLimit(`login:${ip}:${identifier.toLowerCase()}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait before retrying." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const db = await getDb();
  type UserRow = {
    id: string;
    tenant_id: string | null;
    email: string;
    full_name: string;
    password_hash: string;
    role: string;
    is_active: number;
  };

  let user: UserRow | undefined;
  if (identifier.includes("@")) {
    const emailLower = identifier.toLowerCase();
    user = await db.get<UserRow>(
      `SELECT id, tenant_id, email, full_name, password_hash, role, is_active
       FROM users
       WHERE lower(email) = ?
          OR id IN (SELECT user_id FROM employees WHERE lower(work_email) = ? AND is_active = 1 AND user_id IS NOT NULL)
       LIMIT 1`,
      emailLower,
      emailLower
    );
  } else {
    const matches = await db.all<UserRow>(
      `SELECT u.id, u.tenant_id, u.email, u.full_name, u.password_hash, u.role, u.is_active
       FROM employees e
       JOIN users u ON u.id = e.user_id
       WHERE upper(e.employee_code) = ? AND e.is_active = 1`,
      identifier.toUpperCase()
    );
    if (matches.length > 1) {
      return NextResponse.json(
        { error: "Multiple companies share this Employee ID. Please sign in with your Work Email." },
        { status: 400 }
      );
    }
    user = matches[0];
  }

  if (!user || Number(user.is_active) !== 1 || !verifyPassword(parsed.data.password, user.password_hash)) {
    return NextResponse.json({ error: "Invalid email/ID or password" }, { status: 401 });
  }

  if (user.tenant_id) {
    const tenant = await db.get<{ status: string }>(
      `SELECT status FROM tenants WHERE id = ?`,
      user.tenant_id
    );
    if (tenant?.status === "SUSPENDED") {
      return NextResponse.json(
        { error: "This company workspace is currently suspended." },
        { status: 403 }
      );
    }
  }

  const { rawToken, sessionId, expiresAt } = await createUserSession({
    userId: user.id,
    tenantId: user.tenant_id,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent") ?? "",
  });

  await writeAuditLog({
    tenantId: user.tenant_id,
    actorUserId: user.id,
    actorRole: user.role,
    action: "AUTH_LOGIN",
    entityType: "session",
    entityId: sessionId,
    ipAddress: ip,
  });

  const redirectTo = user.role === "PLATFORM_OWNER" ? "/platform" : user.role === "HR_ADMIN" ? "/app/hr" : "/app";
  const res = NextResponse.json({
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      tenantId: user.tenant_id,
    },
    redirectTo,
  });
  attachSessionCookie(res, rawToken, expiresAt, req);
  return res;
}

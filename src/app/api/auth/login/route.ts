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
  email: z.string().email().max(200),
  password: z.string().min(6).max(200),
});

export async function POST(req: NextRequest) {
  ensureSeeded();
  const ip = getClientIp(req.headers);
  const parsed = await parseJsonBody(req, loginSchema);
  if (!parsed.ok) return parsed.response;

  const email = parsed.data.email.trim().toLowerCase();
  const rl = checkRateLimit(`login:${ip}:${email}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait before retrying." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, tenant_id, email, full_name, password_hash, role, is_active
       FROM users WHERE lower(email) = ?`
    )
    .get(email) as
    | {
        id: string;
        tenant_id: string | null;
        email: string;
        full_name: string;
        password_hash: string;
        role: string;
        is_active: number;
      }
    | undefined;

  if (!user || user.is_active !== 1 || !verifyPassword(parsed.data.password, user.password_hash)) {
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  if (user.tenant_id) {
    const tenant = db.prepare(`SELECT status FROM tenants WHERE id = ?`).get(user.tenant_id) as
      | { status: string }
      | undefined;
    if (tenant?.status === "SUSPENDED") {
      return NextResponse.json(
        { error: "This company workspace is currently suspended." },
        { status: 403 }
      );
    }
  }

  const { rawToken, sessionId, expiresAt } = createUserSession({
    userId: user.id,
    tenantId: user.tenant_id,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent") ?? "",
  });

  writeAuditLog({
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
  attachSessionCookie(res, rawToken, expiresAt);
  return res;
}

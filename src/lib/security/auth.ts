import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { generateOpaqueToken, newId, sha256Hex } from "./crypto";
import { hasPermission, type Permission, type Role } from "./rbac";

export const SESSION_COOKIE_NAME = "deplorix_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface SessionContext {
  sessionId: string;
  userId: string;
  email: string;
  fullName: string;
  role: Role;
  tenantId: string | null;
  tenantName: string | null;
  tenantStatus: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  impersonationSessionId: string | null;
}

export async function createUserSession(params: {
  userId: string;
  tenantId: string | null;
  ipAddress?: string;
  userAgent?: string;
  impersonationSessionId?: string | null;
}): Promise<{ rawToken: string; sessionId: string; expiresAt: string }> {
  const db = await getDb();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const sessionId = newId("sess");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  await db.run(
    `INSERT INTO sessions (
      id, user_id, tenant_id, token_hash, impersonation_session_id,
      ip_address, user_agent, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    sessionId,
    params.userId,
    params.tenantId,
    tokenHash,
    params.impersonationSessionId ?? null,
    params.ipAddress ?? "",
    params.userAgent ?? "",
    expiresAt,
    now.toISOString()
  );

  await db.run(`UPDATE users SET last_login_at = ? WHERE id = ?`, now.toISOString(), params.userId);
  return { rawToken, sessionId, expiresAt };
}

export async function revokeSessionByToken(rawToken: string): Promise<void> {
  const db = await getDb();
  const tokenHash = sha256Hex(rawToken);
  await db.run(
    `UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`,
    new Date().toISOString(),
    tokenHash
  );
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
    new Date().toISOString(),
    userId
  );
}

export async function resolveSessionFromToken(rawToken: string | undefined): Promise<SessionContext | null> {
  if (!rawToken || rawToken.length < 32) return null;
  const db = await getDb();
  const tokenHash = sha256Hex(rawToken);
  const row = await db.get<{
    session_id: string;
    user_id: string;
    session_tenant_id: string | null;
    impersonation_session_id: string | null;
    expires_at: string;
    revoked_at: string | null;
    email: string;
    full_name: string;
    role: Role;
    user_active: number;
    tenant_name: string | null;
    tenant_status: string | null;
  }>(
    `SELECT
      s.id AS session_id,
      s.user_id,
      s.tenant_id AS session_tenant_id,
      s.impersonation_session_id,
      s.expires_at,
      s.revoked_at,
      u.email,
      u.full_name,
      u.role,
      u.is_active AS user_active,
      t.name AS tenant_name,
      t.status AS tenant_status
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN tenants t ON t.id = s.tenant_id
    WHERE s.token_hash = ?`,
    tokenHash
  );

  if (!row) return null;
  if (row.revoked_at) return null;
  if (Number(row.user_active) !== 1) return null;
  if (Date.now() > Date.parse(row.expires_at)) return null;

  let effectiveRole: Role = row.role;
  let effectiveTenantId = row.session_tenant_id;

  if (row.impersonation_session_id) {
    const imp = await db.get<{ target_tenant_id: string; status: string; expires_at: string }>(
      `SELECT target_tenant_id, status, expires_at
       FROM support_impersonation_sessions
       WHERE id = ?`,
      row.impersonation_session_id
    );

    if (!imp || imp.status !== "APPROVED" || Date.now() > Date.parse(imp.expires_at)) {
      return null;
    }
    effectiveTenantId = imp.target_tenant_id;
    effectiveRole = "HR_ADMIN";
  }

  let employeeId: string | null = null;
  let employeeCode: string | null = null;
  if (effectiveTenantId) {
    const emp = await db.get<{ id: string; employee_code: string }>(
      `SELECT id, employee_code FROM employees WHERE tenant_id = ? AND user_id = ? AND is_active = 1`,
      effectiveTenantId,
      row.user_id
    );
    if (emp) {
      employeeId = emp.id;
      employeeCode = emp.employee_code;
    }
  }

  return {
    sessionId: row.session_id,
    userId: row.user_id,
    email: row.email,
    fullName: row.full_name,
    role: effectiveRole,
    tenantId: effectiveTenantId,
    tenantName: row.tenant_name,
    tenantStatus: row.tenant_status,
    employeeId,
    employeeCode,
    impersonationSessionId: row.impersonation_session_id,
  };
}

export async function getServerSession(): Promise<SessionContext | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  return resolveSessionFromToken(token);
}

export async function requireTenantSession(
  requiredPermission?: Permission
): Promise<{ ok: true; session: SessionContext & { tenantId: string } } | { ok: false; response: NextResponse }> {
  const session = await getServerSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }
  if (!session.tenantId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Platform accounts cannot access tenant employee data without an approved support session" },
        { status: 403 }
      ),
    };
  }
  if (session.tenantStatus === "SUSPENDED") {
    return {
      ok: false,
      response: NextResponse.json({ error: "Workspace suspended. Contact platform support." }, { status: 403 }),
    };
  }
  if (requiredPermission && !hasPermission(session.role, requiredPermission)) {
    return {
      ok: false,
      response: NextResponse.json({ error: `Forbidden: missing ${requiredPermission}` }, { status: 403 }),
    };
  }
  return {
    ok: true,
    session: session as SessionContext & { tenantId: string },
  };
}

export async function requirePlatformSession(): Promise<
  { ok: true; session: SessionContext } | { ok: false; response: NextResponse }
> {
  const session = await getServerSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }
  if (session.role !== "PLATFORM_OWNER") {
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden: Platform Owner access required" }, { status: 403 }),
    };
  }
  return { ok: true, session };
}

function shouldUseSecureCookie(req?: NextRequest): boolean {
  if (req) {
    const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim();
    if (proto) return proto === "https";
    return req.nextUrl.protocol === "https:";
  }
  return process.env.NODE_ENV === "production";
}

export function attachSessionCookie(
  res: NextResponse,
  rawToken: string,
  expiresAt: string,
  req?: NextRequest
): void {
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: shouldUseSecureCookie(req),
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(res: NextResponse, req?: NextRequest): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: shouldUseSecureCookie(req),
    maxAge: 0,
  });
}

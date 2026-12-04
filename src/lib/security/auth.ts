import { cookies } from "next/headers";
import { NextResponse } from "next/server";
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

export function createUserSession(params: {
  userId: string;
  tenantId: string | null;
  ipAddress?: string;
  userAgent?: string;
  impersonationSessionId?: string | null;
}): { rawToken: string; sessionId: string; expiresAt: string } {
  const db = getDb();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const sessionId = newId("sess");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  db.prepare(
    `INSERT INTO sessions (
      id, user_id, tenant_id, token_hash, impersonation_session_id,
      ip_address, user_agent, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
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

  db.prepare(`UPDATE users SET last_login_at = ? WHERE id = ?`).run(now.toISOString(), params.userId);
  return { rawToken, sessionId, expiresAt };
}

export function revokeSessionByToken(rawToken: string): void {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  db.prepare(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`).run(
    new Date().toISOString(),
    tokenHash
  );
}

export function revokeAllUserSessions(userId: string): void {
  const db = getDb();
  db.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).run(
    new Date().toISOString(),
    userId
  );
}

export function resolveSessionFromToken(rawToken: string | undefined): SessionContext | null {
  if (!rawToken || rawToken.length < 32) return null;
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const row = db
    .prepare(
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
      WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | {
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
      }
    | undefined;

  if (!row) return null;
  if (row.revoked_at) return null;
  if (row.user_active !== 1) return null;
  if (Date.now() > Date.parse(row.expires_at)) return null;

  let effectiveRole: Role = row.role;
  let effectiveTenantId = row.session_tenant_id;

  // If this is a support impersonation session, verify the approval is still APPROVED and unexpired
  if (row.impersonation_session_id) {
    const imp = db
      .prepare(
        `SELECT target_tenant_id, status, expires_at
         FROM support_impersonation_sessions
         WHERE id = ?`
      )
      .get(row.impersonation_session_id) as
      | { target_tenant_id: string; status: string; expires_at: string }
      | undefined;

    if (!imp || imp.status !== "APPROVED" || Date.now() > Date.parse(imp.expires_at)) {
      return null;
    }
    effectiveTenantId = imp.target_tenant_id;
    effectiveRole = "HR_ADMIN"; // scoped temporary support role inside approved tenant
  }

  let employeeId: string | null = null;
  let employeeCode: string | null = null;
  if (effectiveTenantId) {
    const emp = db
      .prepare(`SELECT id, employee_code FROM employees WHERE tenant_id = ? AND user_id = ? AND is_active = 1`)
      .get(effectiveTenantId, row.user_id) as { id: string; employee_code: string } | undefined;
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

export function attachSessionCookie(res: NextResponse, rawToken: string, expiresAt: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

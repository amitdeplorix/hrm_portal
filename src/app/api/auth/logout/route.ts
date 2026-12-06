import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { guardMutationOrigin } from "@/lib/http";
import {
  clearSessionCookie,
  getServerSession,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
} from "@/lib/security/auth";
import { writeAuditLog } from "@/lib/security/audit";

export async function POST(req: NextRequest) {
  const originErr = guardMutationOrigin(req);
  if (originErr) return originErr;

  const session = await getServerSession();
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE_NAME)?.value;

  if (token) {
    await revokeSessionByToken(token);
  }
  if (session) {
    await writeAuditLog({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "AUTH_LOGOUT",
      entityType: "session",
      entityId: session.sessionId,
    });
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, req);
  return res;
}

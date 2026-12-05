import { NextRequest, NextResponse } from "next/server";
import { guardMutationOrigin } from "@/lib/http";
import { clearSessionCookie, getServerSession, revokeAllUserSessions } from "@/lib/security/auth";
import { writeAuditLog } from "@/lib/security/audit";

export async function POST(req: NextRequest) {
  const originErr = guardMutationOrigin(req);
  if (originErr) return originErr;

  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  await revokeAllUserSessions(session.userId);
  await writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "AUTH_REVOKE_ALL_SESSIONS",
    entityType: "user",
    entityId: session.userId,
  });

  const res = NextResponse.json({ ok: true, message: "All sessions revoked" });
  clearSessionCookie(res);
  return res;
}

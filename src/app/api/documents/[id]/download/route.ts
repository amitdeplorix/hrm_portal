import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import { readFromVaultAsync, verifyVaultToken } from "@/lib/security/vault";
import { newId } from "@/lib/security/crypto";
import { getClientIp } from "@/lib/security/rate-limit";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  ensureSeeded();
  const auth = await requireTenantSession("DOCUMENT_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const token = req.nextUrl.searchParams.get("token") ?? "";
  const claims = verifyVaultToken(token);
  if (!claims) {
    return NextResponse.json({ error: "Invalid or expired signed document link" }, { status: 403 });
  }
  if (claims.docId !== id || claims.tenantId !== session.tenantId || claims.userId !== session.userId) {
    return NextResponse.json({ error: "Signed link does not match your active session" }, { status: 403 });
  }

  const db = getDb();
  const doc = db
    .prepare(`SELECT * FROM documents WHERE id = ? AND tenant_id = ?`)
    .get(id, session.tenantId) as
    | {
        id: string;
        tenant_id: string;
        employee_id: string | null;
        file_name: string;
        storage_key: string;
        mime_type: string;
      }
    | undefined;

  if (!doc) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const isOwner = doc.employee_id && doc.employee_id === session.employeeId;
  if (!isOwner && !hasPermission(session.role, "DOCUMENT_ADMIN")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const payload = await readFromVaultAsync(doc.tenant_id, doc.storage_key);
    db.prepare(
      `INSERT INTO document_access_logs (id, tenant_id, document_id, user_id, action, ip_address, created_at)
       VALUES (?, ?, ?, ?, 'DOWNLOAD', ?, ?)`
    ).run(newId("dal"), session.tenantId, doc.id, session.userId, getClientIp(req.headers), new Date().toISOString());

    return new NextResponse(new Uint8Array(payload), {
      status: 200,
      headers: {
        "Content-Type": doc.mime_type,
        "Content-Disposition": `attachment; filename="${doc.file_name}"`,
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Document payload unavailable" }, { status: 404 });
  }
}

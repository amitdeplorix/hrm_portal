import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const verifySchema = z.object({
  status: z.enum(["VERIFIED", "REJECTED"]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  ensureSeeded();
  const auth = await requireTenantSession("DOCUMENT_ADMIN");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const parsed = await parseJsonBody(req, verifySchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const doc = db
    .prepare(`SELECT id, employee_id, category, verification_status FROM documents WHERE id = ? AND tenant_id = ?`)
    .get(id, session.tenantId) as
    | { id: string; employee_id: string | null; category: string; verification_status: string }
    | undefined;
  if (!doc) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE documents SET verification_status = ?, verified_by_user_id = ?, verified_at = ?
     WHERE id = ? AND tenant_id = ?`
  ).run(parsed.data.status, session.userId, now, id, session.tenantId);

  if (parsed.data.status === "VERIFIED" && doc.employee_id && (doc.category === "KYC" || doc.category === "PAN")) {
    db.prepare(
      `UPDATE employee_statutory_details SET kyc_verified = 1, updated_at = ? WHERE employee_id = ? AND tenant_id = ?`
    ).run(now, doc.employee_id, session.tenantId);
  }

  db.prepare(
    `INSERT INTO document_access_logs (id, tenant_id, document_id, user_id, action, created_at)
     VALUES (?, ?, ?, ?, 'VERIFY', ?)`
  ).run(newId("dal"), session.tenantId, id, session.userId, now);

  writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: `DOCUMENT_${parsed.data.status}`,
    entityType: "document",
    entityId: id,
    before: { status: doc.verification_status },
    after: { status: parsed.data.status },
  });

  return NextResponse.json({ ok: true, status: parsed.data.status });
}

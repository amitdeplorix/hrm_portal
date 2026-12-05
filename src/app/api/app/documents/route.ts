import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import { createShortLivedDownloadUrl, saveToVaultAsync } from "@/lib/security/vault";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const uploadSchema = z.object({
  employeeId: z.string().optional(),
  category: z.enum(["KYC", "PAN", "BANK", "OFFER_LETTER", "POLICY", "OTHER"]),
  title: z.string().min(3).max(160),
  fileName: z.string().min(3).max(120),
  mimeType: z.enum(["application/pdf", "image/png", "image/jpeg", "text/plain", "text/csv"]),
  contentBase64: z.string().min(4).max(7_000_000),
});

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession("DOCUMENT_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const parsed = await parseJsonBody(req, uploadSchema);
  if (!parsed.ok) return parsed.response;

  const targetEmpId = parsed.data.employeeId || session.employeeId;
  if (!targetEmpId) {
    return NextResponse.json({ error: "Target employee ID is required" }, { status: 400 });
  }
  if (targetEmpId !== session.employeeId && !hasPermission(session.role, "DOCUMENT_ADMIN")) {
    return NextResponse.json({ error: "Forbidden: cannot upload documents for another employee" }, { status: 403 });
  }

  const db = await getDb();
  const empExists = await db.get<{ id: string }>(
    `SELECT id FROM employees WHERE id = ? AND tenant_id = ?`,
    targetEmpId,
    session.tenantId
  );
  if (!empExists) {
    return NextResponse.json({ error: "Employee not found in this workspace" }, { status: 404 });
  }

  try {
    const buffer = Buffer.from(parsed.data.contentBase64, "base64");
    const saved = await saveToVaultAsync({
      tenantId: session.tenantId,
      mimeType: parsed.data.mimeType,
      buffer,
      originalName: parsed.data.fileName,
    });

    const docId = newId("doc");
    await db.run(
      `INSERT INTO documents (
        id, tenant_id, employee_id, category, title, file_name, storage_key,
        mime_type, size_bytes, verification_status, uploaded_by_user_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
      docId,
      session.tenantId,
      targetEmpId,
      parsed.data.category,
      parsed.data.title.trim(),
      saved.safeFileName,
      saved.storageKey,
      parsed.data.mimeType,
      saved.sizeBytes,
      session.userId,
      new Date().toISOString()
    );

    await writeAuditLog({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorRole: session.role,
      action: "DOCUMENT_UPLOADED",
      entityType: "document",
      entityId: docId,
      after: { title: parsed.data.title, category: parsed.data.category, targetEmpId },
    });

    return NextResponse.json(
      {
        ok: true,
        id: docId,
        downloadUrl: createShortLivedDownloadUrl({
          docId,
          tenantId: session.tenantId,
          userId: session.userId,
        }),
      },
      { status: 201 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

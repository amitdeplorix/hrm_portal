import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const policySchema = z.object({
  title: z.string().min(4).max(160),
  version: z.string().min(2).max(20),
  summary: z.string().min(10).max(400),
  contentMarkdown: z.string().min(10).max(10000),
  isMandatory: z.boolean().default(true),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().default("2026-12-31"),
});

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession("POLICY_WRITE");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const parsed = await parseJsonBody(req, policySchema);
  if (!parsed.ok) return parsed.response;

  const db = await getDb();
  const id = newId("pol");
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO policies (id, tenant_id, title, version, summary, content_markdown, is_mandatory, due_date, published_by_user_id, published_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    session.tenantId,
    parsed.data.title.trim(),
    parsed.data.version.trim(),
    parsed.data.summary.trim(),
    parsed.data.contentMarkdown.trim(),
    parsed.data.isMandatory ? 1 : 0,
    parsed.data.dueDate,
    session.userId,
    now
  );

  await writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "POLICY_PUBLISHED",
    entityType: "policy",
    entityId: id,
    after: { title: parsed.data.title, version: parsed.data.version },
  });

  return NextResponse.json({ ok: true, id }, { status: 201 });
}

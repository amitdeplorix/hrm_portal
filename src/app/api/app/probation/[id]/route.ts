import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const probationSchema = z.object({
  outcome: z.enum(["CONFIRMED", "EXTENDED"]),
  feedback: z.string().min(4).max(1000),
  extendUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const auth = await requireTenantSession("PROBATION_REVIEW");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const parsed = await parseJsonBody(req, probationSchema);
  if (!parsed.ok) return parsed.response;

  try {
    await withTransaction(async (db) => {
      const rev = await db.get<{
        id: string;
        employee_id: string;
        outcome: string;
        full_name: string;
        employee_code: string;
      }>(
        `SELECT pr.*, e.full_name, e.employee_code
         FROM probation_reviews pr
         JOIN employees e ON e.id = pr.employee_id
         WHERE pr.id = ? AND pr.tenant_id = ?`,
        id,
        session.tenantId
      );

      if (!rev) throw new Error("NOT_FOUND");
      if (rev.outcome !== "PENDING") throw new Error("Probation review already completed");

      const now = new Date().toISOString();
      await db.run(
        `UPDATE probation_reviews
         SET outcome = ?, manager_feedback = ?, reviewed_by_user_id = ?, reviewed_at = ?
         WHERE id = ? AND tenant_id = ?`,
        parsed.data.outcome,
        parsed.data.feedback.trim(),
        session.userId,
        now,
        id,
        session.tenantId
      );

      if (parsed.data.outcome === "CONFIRMED") {
        await db.run(
          `UPDATE employees SET lifecycle_status = 'Confirmed', confirmation_date = ?
           WHERE id = ? AND tenant_id = ?`,
          now.slice(0, 10),
          rev.employee_id,
          session.tenantId
        );

        await db.run(
          `INSERT INTO generated_letters (id, tenant_id, employee_id, letter_type, title, body_markdown, issued_by_user_id, issued_at)
           VALUES (?, ?, ?, 'CONFIRMATION', ?, ?, ?, ?)`,
          newId("ltr"),
          session.tenantId,
          rev.employee_id,
          `Confirmation Letter — ${rev.full_name}`,
          `# Confirmation of Employment\n\nDear ${rev.full_name} (${rev.employee_code}),\n\nFollowing your probation review, your employment is hereby confirmed effective ${now.slice(0, 10)}.`,
          session.userId,
          now
        );
      } else if (parsed.data.extendUntil) {
        await db.run(
          `UPDATE employees SET probation_end_date = ? WHERE id = ? AND tenant_id = ?`,
          parsed.data.extendUntil,
          rev.employee_id,
          session.tenantId
        );
      }

      await writeAuditLog({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorRole: session.role,
        action: `PROBATION_${parsed.data.outcome}`,
        entityType: "probation_review",
        entityId: id,
        after: parsed.data,
      });
    });

    return NextResponse.json({ ok: true, outcome: parsed.data.outcome });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed";
    if (msg === "NOT_FOUND") return NextResponse.json({ error: "Probation review not found" }, { status: 404 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

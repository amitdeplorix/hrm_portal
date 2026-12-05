import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const reviewSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().max(300).optional().default(""),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const auth = await requireTenantSession("ATTENDANCE_ADMIN");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const parsed = await parseJsonBody(req, reviewSchema);
  if (!parsed.ok) return parsed.response;

  try {
    await withTransaction(async (db) => {
      const row = await db.get<{
        id: string;
        employee_id: string;
        work_date: string;
        requested_check_in: string;
        requested_check_out: string;
        status: string;
      }>(`SELECT * FROM attendance_corrections WHERE id = ? AND tenant_id = ?`, id, session.tenantId);

      if (!row) {
        throw new Error("NOT_FOUND");
      }
      if (row.status !== "PENDING") {
        throw new Error("Correction already reviewed");
      }

      const now = new Date().toISOString();
      await db.run(
        `UPDATE attendance_corrections
         SET status = ?, reviewed_by_user_id = ?, review_note = ?, reviewed_at = ?
         WHERE id = ? AND tenant_id = ?`,
        parsed.data.decision,
        session.userId,
        parsed.data.reviewNote,
        now,
        id,
        session.tenantId
      );

      if (parsed.data.decision === "APPROVED") {
        await db.run(
          `INSERT INTO attendance_events (
            id, tenant_id, employee_id, work_date, event_type, occurred_at,
            source, idempotency_key, actor_user_id, note, created_at
          ) VALUES (?, ?, ?, ?, 'APPROVED_REGULARISATION', ?, 'HR_CORRECTION', ?, ?, ?, ?)`,
          newId("att"),
          session.tenantId,
          row.employee_id,
          row.work_date,
          `${row.work_date}T05:30:00.000Z`,
          `reg_${row.id}`,
          session.userId,
          `Regularised (${row.requested_check_in} - ${row.requested_check_out})`,
          now
        );
      }

      await writeAuditLog({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorRole: session.role,
        action: `ATTENDANCE_CORRECTION_${parsed.data.decision}`,
        entityType: "attendance_correction",
        entityId: id,
        before: { status: row.status },
        after: { status: parsed.data.decision, reviewNote: parsed.data.reviewNote },
      });
    });

    return NextResponse.json({ ok: true, status: parsed.data.decision });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed";
    if (msg === "NOT_FOUND") {
      return NextResponse.json({ error: "Correction request not found" }, { status: 404 });
    }
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

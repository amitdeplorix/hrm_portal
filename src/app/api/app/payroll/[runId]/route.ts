import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import { transitionPayrollRun } from "@/lib/domain/payroll";
import { writeAuditLog } from "@/lib/security/audit";

const patchPayrollSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("TRANSITION"),
    targetStatus: z.enum(["REVIEW", "APPROVED", "LOCKED", "PAID", "REOPENED"]),
    reason: z.string().max(300).optional(),
  }),
  z.object({
    action: z.literal("ADJUST_ENTRY"),
    entryId: z.string().min(2),
    bonusInr: z.number().int().min(0).max(5000000).default(0),
    otherDeductionInr: z.number().int().min(0).max(5000000).default(0),
    note: z.string().min(3).max(300),
  }),
]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  ensureSeeded();
  const auth = await requireTenantSession("PAYROLL_READ");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { runId } = await context.params;

  const parsed = await parseJsonBody(req, patchPayrollSchema);
  if (!parsed.ok) return parsed.response;

  const data = parsed.data;
  if (data.action === "TRANSITION") {
    const permMap: Record<string, Parameters<typeof hasPermission>[1]> = {
      REVIEW: "PAYROLL_RUN",
      APPROVED: "PAYROLL_APPROVE",
      LOCKED: "PAYROLL_LOCK",
      PAID: "PAYROLL_PAYMENT_WRITE",
      REOPENED: "PAYROLL_REOPEN",
    };
    const needed = permMap[data.targetStatus];
    if (!hasPermission(session.role, needed)) {
      return NextResponse.json({ error: `Forbidden: missing ${needed}` }, { status: 403 });
    }

    try {
      const res = transitionPayrollRun({
        tenantId: session.tenantId,
        runId,
        targetStatus: data.targetStatus,
        actorUserId: session.userId,
        actorRole: session.role,
        reason: data.reason,
      });
      return NextResponse.json({ ok: true, ...res });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Transition failed";
      return NextResponse.json({ error: msg }, { status: 400 });
    }
  }

  // Manual adjustment
  if (!hasPermission(session.role, "PAYROLL_RUN")) {
    return NextResponse.json({ error: "Forbidden: missing PAYROLL_RUN" }, { status: 403 });
  }

  const db = getDb();
  const run = db
    .prepare(`SELECT id, status FROM payroll_runs WHERE id = ? AND tenant_id = ?`)
    .get(runId, session.tenantId) as { id: string; status: string } | undefined;

  if (!run) {
    return NextResponse.json({ error: "Payroll run not found" }, { status: 404 });
  }
  if (run.status === "LOCKED" || run.status === "PAID" || run.status === "APPROVED") {
    return NextResponse.json(
      { error: `Payroll run is ${run.status}. Reopen with authorization before adjusting.` },
      { status: 409 }
    );
  }

  const entry = db
    .prepare(`SELECT * FROM payroll_entries WHERE id = ? AND payroll_run_id = ? AND tenant_id = ?`)
    .get(data.entryId, runId, session.tenantId) as
    | {
        id: string;
        basic_inr: number;
        hra_inr: number;
        special_inr: number;
        conveyance_inr: number;
        reimbursement_inr: number;
        pf_employee_inr: number;
        esi_employee_inr: number;
        pt_inr: number;
        tds_inr: number;
        bonus_inr: number;
        other_deduction_inr: number;
      }
    | undefined;

  if (!entry) {
    return NextResponse.json({ error: "Payroll entry not found" }, { status: 404 });
  }

  const newGross =
    entry.basic_inr +
    entry.hra_inr +
    entry.special_inr +
    entry.conveyance_inr +
    entry.reimbursement_inr +
    data.bonusInr;
  const newDed =
    entry.pf_employee_inr +
    entry.esi_employee_inr +
    entry.pt_inr +
    entry.tds_inr +
    data.otherDeductionInr;
  const newNet = newGross - newDed;

  db.prepare(
    `UPDATE payroll_entries
     SET bonus_inr = ?, other_deduction_inr = ?, gross_inr = ?, total_deductions_inr = ?, net_pay_inr = ?, adjustment_note = ?
     WHERE id = ? AND tenant_id = ?`
  ).run(data.bonusInr, data.otherDeductionInr, newGross, newDed, newNet, data.note, entry.id, session.tenantId);

  const sums = db
    .prepare(
      `SELECT COALESCE(SUM(gross_inr),0) AS g, COALESCE(SUM(total_deductions_inr),0) AS d, COALESCE(SUM(net_pay_inr),0) AS n
       FROM payroll_entries WHERE payroll_run_id = ? AND tenant_id = ?`
    )
    .get(runId, session.tenantId) as { g: number; d: number; n: number };

  db.prepare(
    `UPDATE payroll_runs SET total_gross_inr = ?, total_deductions_inr = ?, total_net_inr = ?, updated_at = ?
     WHERE id = ? AND tenant_id = ?`
  ).run(sums.g, sums.d, sums.n, new Date().toISOString(), runId, session.tenantId);

  writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "PAYROLL_MANUAL_ADJUSTMENT",
    entityType: "payroll_entry",
    entityId: entry.id,
    before: { bonusInr: entry.bonus_inr, otherDeductionInr: entry.other_deduction_inr },
    after: { bonusInr: data.bonusInr, otherDeductionInr: data.otherDeductionInr, newNet },
    reason: data.note,
  });

  return NextResponse.json({ ok: true, newGross, newDed, newNet });
}

import { getDb, withTransaction } from "@/db/client";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

export type PayrollStatus = "DRAFT" | "REVIEW" | "APPROVED" | "LOCKED" | "PAID" | "REOPENED";

export interface SalaryCalculationInput {
  monthlyBasic: number;
  monthlyHra: number;
  monthlySpecial: number;
  monthlyConveyance: number;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  workingDays: number;
  paidDays: number;
  bonus?: number;
  reimbursement?: number;
  otherDeduction?: number;
}

/**
 * Computes India statutory payroll figures with configurable applicability.
 * Deterministic integer INR rounding.
 */
export function calculateIndianPayrollEntry(input: SalaryCalculationInput) {
  const ratio =
    input.workingDays > 0
      ? Math.min(1, Math.max(0, input.paidDays / input.workingDays))
      : 1;

  const basic = Math.round(input.monthlyBasic * ratio);
  const hra = Math.round(input.monthlyHra * ratio);
  const special = Math.round(input.monthlySpecial * ratio);
  const conveyance = Math.round(input.monthlyConveyance * ratio);
  const bonus = Math.round(input.bonus ?? 0);
  const reimbursement = Math.round(input.reimbursement ?? 0);

  const gross = basic + hra + special + conveyance + bonus + reimbursement;

  // PF: 12% of Basic capped at ₹15,000 basic wage ceiling (₹1,800/mo)
  const pfWage = Math.min(basic, 15000);
  const pfEmployee = input.pfApplicable ? Math.round(pfWage * 0.12) : 0;

  // ESI: 0.75% of gross if gross <= 21,000
  const esiEmployee = input.esiApplicable && gross <= 21000 ? Math.ceil(gross * 0.0075) : 0;

  // Karnataka Professional Tax slab: ₹200/month when gross >= ₹15,000
  const pt = input.ptApplicable && gross >= 15000 ? 200 : 0;

  // Annualized New Regime TDS estimate (FY 2025-26/2026-27): ₹75,000 standard deduction, rebate up to ₹12L
  const annualizedTaxable = Math.max(0, gross * 12 - 75000);
  let annualTax = 0;
  if (annualizedTaxable > 1200000) {
    const slabs: Array<[number, number, number]> = [
      [400000, 800000, 0.05],
      [800000, 1200000, 0.1],
      [1200000, 1600000, 0.15],
      [1600000, 2000000, 0.2],
      [2000000, 2400000, 0.25],
      [2400000, Number.POSITIVE_INFINITY, 0.3],
    ];
    for (const [low, high, rate] of slabs) {
      if (annualizedTaxable > low) {
        annualTax += (Math.min(annualizedTaxable, high) - low) * rate;
      }
    }
    annualTax = annualTax * 1.04; // 4% Health & Education Cess
  }
  const tds = Math.round(annualTax / 12);
  const otherDeduction = Math.round(input.otherDeduction ?? 0);

  const totalDeductions = pfEmployee + esiEmployee + pt + tds + otherDeduction;
  const netPay = gross - totalDeductions;

  return {
    basic,
    hra,
    special,
    conveyance,
    bonus,
    reimbursement,
    pfEmployee,
    esiEmployee,
    pt,
    tds,
    otherDeduction,
    gross,
    totalDeductions,
    netPay,
  };
}

export function runOrRecalculatePayroll(params: {
  tenantId: string;
  periodMonth: string; // YYYY-MM
  actorUserId: string;
  actorRole: string;
}) {
  return withTransaction((db) => {
    const existingRun = db
      .prepare(`SELECT * FROM payroll_runs WHERE tenant_id = ? AND period_month = ?`)
      .get(params.tenantId, params.periodMonth) as
      | { id: string; status: PayrollStatus }
      | undefined;

    if (existingRun && (existingRun.status === "LOCKED" || existingRun.status === "PAID" || existingRun.status === "APPROVED")) {
      throw new Error(`Payroll run for ${params.periodMonth} is ${existingRun.status} and cannot be recalculated without reopening`);
    }

    const runId = existingRun?.id ?? newId("prun");
    const now = new Date().toISOString();

    if (!existingRun) {
      db.prepare(
        `INSERT INTO payroll_runs (
          id, tenant_id, period_month, status, payment_status, created_by_user_id, created_at, updated_at
        ) VALUES (?, ?, ?, 'DRAFT', 'NOT_INITIATED', ?, ?, ?)`
      ).run(runId, params.tenantId, params.periodMonth, params.actorUserId, now, now);
    } else {
      db.prepare(`DELETE FROM payroll_entries WHERE payroll_run_id = ? AND tenant_id = ?`).run(
        runId,
        params.tenantId
      );
    }

    const employees = db
      .prepare(
        `SELECT e.id, e.full_name, e.employee_code,
          sv.id AS salary_version_id, sv.monthly_basic_inr, sv.monthly_hra_inr,
          sv.monthly_special_inr, sv.monthly_conveyance_inr,
          sv.pf_applicable, sv.esi_applicable, sv.pt_applicable,
          b.account_number, s.pan
        FROM employees e
        LEFT JOIN employee_salary_versions sv
          ON sv.employee_id = e.id AND sv.tenant_id = e.tenant_id AND sv.is_current = 1
        LEFT JOIN employee_bank_details b ON b.employee_id = e.id AND b.tenant_id = e.tenant_id
        LEFT JOIN employee_statutory_details s ON s.employee_id = e.id AND s.tenant_id = e.tenant_id
        WHERE e.tenant_id = ? AND e.is_active = 1`
      )
      .all(params.tenantId) as Array<{
      id: string;
      full_name: string;
      employee_code: string;
      salary_version_id: string | null;
      monthly_basic_inr: number | null;
      monthly_hra_inr: number | null;
      monthly_special_inr: number | null;
      monthly_conveyance_inr: number | null;
      pf_applicable: number | null;
      esi_applicable: number | null;
      pt_applicable: number | null;
      account_number: string | null;
      pan: string | null;
    }>;

    // Count unpaid leave days in the period
    const workingDays = 22;
    let totalGross = 0;
    let totalDed = 0;
    let totalNet = 0;
    let count = 0;

    for (const emp of employees) {
      if (!emp.salary_version_id || emp.monthly_basic_inr === null) continue;
      const flags: string[] = [];
      if (!emp.account_number) flags.push("MISSING_BANK_INFO");
      if (!emp.pan) flags.push("MISSING_PAN");

      const unpaidLeaves = db
        .prepare(
          `SELECT COALESCE(SUM(lr.days_count), 0) AS unpaid_days
           FROM leave_requests lr
           JOIN leave_types lt ON lt.id = lr.leave_type_id
           WHERE lr.tenant_id = ? AND lr.employee_id = ?
             AND lr.status = 'APPROVED' AND lt.paid = 0
             AND substr(lr.start_date, 1, 7) = ?`
        )
        .get(params.tenantId, emp.id, params.periodMonth) as { unpaid_days: number };

      const paidDays = Math.max(0, workingDays - (unpaidLeaves?.unpaid_days ?? 0));
      const calc = calculateIndianPayrollEntry({
        monthlyBasic: emp.monthly_basic_inr,
        monthlyHra: emp.monthly_hra_inr ?? 0,
        monthlySpecial: emp.monthly_special_inr ?? 0,
        monthlyConveyance: emp.monthly_conveyance_inr ?? 0,
        pfApplicable: emp.pf_applicable === 1,
        esiApplicable: emp.esi_applicable === 1,
        ptApplicable: emp.pt_applicable === 1,
        workingDays,
        paidDays,
      });

      if (calc.netPay < 0) flags.push("NEGATIVE_NET_SALARY");

      db.prepare(
        `INSERT INTO payroll_entries (
          id, tenant_id, payroll_run_id, employee_id, salary_version_id,
          paid_days, working_days, basic_inr, hra_inr, special_inr, conveyance_inr,
          pf_employee_inr, esi_employee_inr, pt_inr, tds_inr,
          gross_inr, total_deductions_inr, net_pay_inr, validation_flags_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newId("pent"),
        params.tenantId,
        runId,
        emp.id,
        emp.salary_version_id,
        paidDays,
        workingDays,
        calc.basic,
        calc.hra,
        calc.special,
        calc.conveyance,
        calc.pfEmployee,
        calc.esiEmployee,
        calc.pt,
        calc.tds,
        calc.gross,
        calc.totalDeductions,
        calc.netPay,
        JSON.stringify(flags)
      );

      totalGross += calc.gross;
      totalDed += calc.totalDeductions;
      totalNet += calc.netPay;
      count += 1;
    }

    db.prepare(
      `UPDATE payroll_runs
       SET status = 'REVIEW', total_gross_inr = ?, total_deductions_inr = ?,
           total_net_inr = ?, employee_count = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`
    ).run(totalGross, totalDed, totalNet, count, now, runId, params.tenantId);

    writeAuditLog({
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: "PAYROLL_RUN_CALCULATED",
      entityType: "payroll_run",
      entityId: runId,
      after: { periodMonth: params.periodMonth, employeeCount: count, totalNet },
    });

    return {
      runId,
      periodMonth: params.periodMonth,
      employeeCount: count,
      totalGross,
      totalDed,
      totalNet,
    };
  });
}

export function transitionPayrollRun(params: {
  tenantId: string;
  runId: string;
  targetStatus: PayrollStatus;
  actorUserId: string;
  actorRole: string;
  reason?: string;
}) {
  const db = getDb();
  const run = db
    .prepare(`SELECT * FROM payroll_runs WHERE id = ? AND tenant_id = ?`)
    .get(params.runId, params.tenantId) as
    | { id: string; status: PayrollStatus; period_month: string }
    | undefined;

  if (!run) throw new Error("Payroll run not found");

  const allowed: Record<PayrollStatus, PayrollStatus[]> = {
    DRAFT: ["REVIEW"],
    REVIEW: ["APPROVED", "DRAFT"],
    APPROVED: ["LOCKED", "REVIEW"],
    LOCKED: ["PAID", "REOPENED"],
    PAID: [],
    REOPENED: ["REVIEW", "LOCKED"],
  };

  if (!allowed[run.status]?.includes(params.targetStatus)) {
    throw new Error(`Invalid payroll state transition: ${run.status} -> ${params.targetStatus}`);
  }

  if (params.targetStatus === "REOPENED" && (!params.reason || params.reason.trim().length < 5)) {
    throw new Error("Reopening a locked payroll run requires a detailed audit reason");
  }

  const now = new Date().toISOString();
  const paymentStatus = params.targetStatus === "PAID" ? "PAID" : undefined;

  db.prepare(
    `UPDATE payroll_runs
     SET status = ?,
         approved_by_user_id = CASE WHEN ? = 'APPROVED' THEN ? ELSE approved_by_user_id END,
         locked_by_user_id = CASE WHEN ? = 'LOCKED' THEN ? ELSE locked_by_user_id END,
         locked_at = CASE WHEN ? = 'LOCKED' THEN ? ELSE locked_at END,
         reopen_reason = CASE WHEN ? = 'REOPENED' THEN ? ELSE reopen_reason END,
         payment_status = COALESCE(?, payment_status),
         updated_at = ?
     WHERE id = ? AND tenant_id = ?`
  ).run(
    params.targetStatus,
    params.targetStatus,
    params.actorUserId,
    params.targetStatus,
    params.actorUserId,
    params.targetStatus,
    now,
    params.targetStatus,
    params.reason ?? "",
    paymentStatus ?? null,
    now,
    params.runId,
    params.tenantId
  );

  if (params.targetStatus === "PAID") {
    db.prepare(
      `UPDATE payroll_entries SET payment_status = 'PAID', paid_at = ?, payment_reference = COALESCE(NULLIF(payment_reference, ''), 'NEFT-' || substr(id, 1, 8))
       WHERE payroll_run_id = ? AND tenant_id = ?`
    ).run(now, params.runId, params.tenantId);
  }

  writeAuditLog({
    tenantId: params.tenantId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: `PAYROLL_${params.targetStatus}`,
    entityType: "payroll_run",
    entityId: params.runId,
    before: { status: run.status },
    after: { status: params.targetStatus },
    reason: params.reason ?? "",
  });

  return { id: params.runId, status: params.targetStatus };
}

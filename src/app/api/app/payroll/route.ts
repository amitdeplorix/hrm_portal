import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";

export async function GET() {
  ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const db = getDb();
  const canViewAllPayroll = hasPermission(session.role, "PAYROLL_READ");

  const myPayslips = session.employeeId
    ? db
        .prepare(
          `SELECT pe.id AS entry_id, pr.period_month, pr.status AS run_status,
             pe.paid_days, pe.working_days, pe.gross_inr, pe.total_deductions_inr,
             pe.net_pay_inr, pe.payment_status, pe.payment_reference
           FROM payroll_entries pe
           JOIN payroll_runs pr ON pr.id = pe.payroll_run_id
           WHERE pe.tenant_id = ? AND pe.employee_id = ? AND pr.status IN ('APPROVED', 'LOCKED', 'PAID')
           ORDER BY pr.period_month DESC`
        )
        .all(session.tenantId, session.employeeId)
    : [];

  if (!canViewAllPayroll) {
    return NextResponse.json({
      canManagePayroll: false,
      runs: [],
      entriesByRun: {},
      myPayslips,
    });
  }

  const runs = db
    .prepare(`SELECT * FROM payroll_runs WHERE tenant_id = ? ORDER BY period_month DESC`)
    .all(session.tenantId) as Array<{ id: string }>;

  const entriesByRun: Record<string, unknown[]> = {};
  for (const r of runs) {
    entriesByRun[r.id] = db
      .prepare(
        `SELECT pe.*, e.full_name, e.employee_code, d.name AS department_name
         FROM payroll_entries pe
         JOIN employees e ON e.id = pe.employee_id
         LEFT JOIN departments d ON d.id = e.department_id
         WHERE pe.tenant_id = ? AND pe.payroll_run_id = ?
         ORDER BY e.employee_code ASC`
      )
      .all(session.tenantId, r.id);
  }

  return NextResponse.json({
    canManagePayroll: true,
    canRun: hasPermission(session.role, "PAYROLL_RUN"),
    canApprove: hasPermission(session.role, "PAYROLL_APPROVE"),
    canLock: hasPermission(session.role, "PAYROLL_LOCK"),
    canReopen: hasPermission(session.role, "PAYROLL_REOPEN"),
    runs,
    entriesByRun,
    myPayslips,
  });
}

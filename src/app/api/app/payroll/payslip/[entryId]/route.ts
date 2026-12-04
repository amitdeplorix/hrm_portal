import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import { maskBankAccount, maskPan } from "@/lib/security/crypto";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ entryId: string }> }
) {
  ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { entryId } = await context.params;

  const db = getDb();
  const row = db
    .prepare(
      `SELECT pe.*, pr.period_month, pr.status AS run_status,
        t.name AS company_name, t.legal_name AS company_legal_name, t.address AS company_address, t.city AS company_city,
        e.full_name, e.employee_code, e.joining_date,
        d.name AS department_name, dsg.title AS designation_title,
        b.bank_name, b.account_number,
        st.pan, st.uan_pf
      FROM payroll_entries pe
      JOIN payroll_runs pr ON pr.id = pe.payroll_run_id
      JOIN tenants t ON t.id = pe.tenant_id
      JOIN employees e ON e.id = pe.employee_id
      LEFT JOIN departments d ON d.id = e.department_id
      LEFT JOIN designations dsg ON dsg.id = e.designation_id
      LEFT JOIN employee_bank_details b ON b.employee_id = e.id AND b.tenant_id = e.tenant_id
      LEFT JOIN employee_statutory_details st ON st.employee_id = e.id AND st.tenant_id = e.tenant_id
      WHERE pe.id = ? AND pe.tenant_id = ?`
    )
    .get(entryId, session.tenantId) as
    | {
        id: string;
        employee_id: string;
        period_month: string;
        run_status: string;
        company_name: string;
        company_legal_name: string;
        company_address: string;
        company_city: string;
        full_name: string;
        employee_code: string;
        joining_date: string;
        department_name: string | null;
        designation_title: string | null;
        bank_name: string | null;
        account_number: string | null;
        pan: string | null;
        uan_pf: string | null;
        paid_days: number;
        working_days: number;
        basic_inr: number;
        hra_inr: number;
        special_inr: number;
        conveyance_inr: number;
        bonus_inr: number;
        reimbursement_inr: number;
        pf_employee_inr: number;
        esi_employee_inr: number;
        pt_inr: number;
        tds_inr: number;
        other_deduction_inr: number;
        gross_inr: number;
        total_deductions_inr: number;
        net_pay_inr: number;
        payment_status: string;
        payment_reference: string;
      }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "Payslip not found" }, { status: 404 });
  }

  const isOwner = session.employeeId === row.employee_id;
  if (!isOwner && !hasPermission(session.role, "PAYROLL_READ")) {
    return NextResponse.json({ error: "Forbidden: cannot view another employee's payslip" }, { status: 403 });
  }

  return NextResponse.json({
    payslip: {
      entryId: row.id,
      periodMonth: row.period_month,
      runStatus: row.run_status,
      companyName: row.company_legal_name || row.company_name,
      companyAddress: `${row.company_address}, ${row.company_city}`,
      employeeName: row.full_name,
      employeeCode: row.employee_code,
      department: row.department_name ?? "General",
      designation: row.designation_title ?? "Member",
      joiningDate: row.joining_date,
      bankName: row.bank_name ?? "HDFC Bank",
      accountMasked: row.account_number ? maskBankAccount(row.account_number) : "Not On File",
      panMasked: row.pan ? maskPan(row.pan) : "Not On File",
      uanPf: row.uan_pf ?? "—",
      paidDays: row.paid_days,
      workingDays: row.working_days,
      earnings: [
        { label: "Basic Salary", amount: row.basic_inr },
        { label: "House Rent Allowance (HRA)", amount: row.hra_inr },
        { label: "Special Allowance", amount: row.special_inr },
        { label: "Conveyance Allowance", amount: row.conveyance_inr },
        ...(row.bonus_inr > 0 ? [{ label: "Bonus / Variable", amount: row.bonus_inr }] : []),
        ...(row.reimbursement_inr > 0 ? [{ label: "Reimbursements", amount: row.reimbursement_inr }] : []),
      ],
      deductions: [
        { label: "Employee PF (12%)", amount: row.pf_employee_inr },
        ...(row.esi_employee_inr > 0 ? [{ label: "ESI (0.75%)", amount: row.esi_employee_inr }] : []),
        { label: "Professional Tax (PT)", amount: row.pt_inr },
        { label: "Income Tax (TDS)", amount: row.tds_inr },
        ...(row.other_deduction_inr > 0 ? [{ label: "Other Deductions", amount: row.other_deduction_inr }] : []),
      ],
      grossInr: row.gross_inr,
      totalDeductionsInr: row.total_deductions_inr,
      netPayInr: row.net_pay_inr,
      paymentStatus: row.payment_status,
      paymentReference: row.payment_reference,
    },
  });
}

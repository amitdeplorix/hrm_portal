"use client";

import React from "react";
import { Lock, Printer, Play } from "lucide-react";
import { formatInr, StatusPill, statusToTone } from "@/components/BrandPrimitives";

interface PayrollRun {
  id: string;
  period_month: string;
  status: string;
  payment_status: string;
  total_gross_inr: number;
  total_deductions_inr: number;
  total_net_inr: number;
  employee_count: number;
}

interface PayrollEntry {
  id: string;
  employee_code: string;
  full_name: string;
  department_name: string;
  paid_days: number;
  working_days: number;
  gross_inr: number;
  total_deductions_inr: number;
  net_pay_inr: number;
  pf_employee_inr: number;
  pt_inr: number;
  tds_inr: number;
  bonus_inr: number;
  adjustment_note: string;
  payment_status: string;
}

interface PayslipSummary {
  entry_id: string;
  period_month: string;
  run_status: string;
  gross_inr: number;
  total_deductions_inr: number;
  net_pay_inr: number;
  payment_status: string;
  payment_reference: string;
}

interface PrintablePayslip {
  entryId: string;
  periodMonth: string;
  companyName: string;
  companyAddress: string;
  employeeName: string;
  employeeCode: string;
  department: string;
  designation: string;
  bankName: string;
  accountMasked: string;
  panMasked: string;
  paidDays: number;
  workingDays: number;
  earnings: Array<{ label: string; amount: number }>;
  deductions: Array<{ label: string; amount: number }>;
  grossInr: number;
  totalDeductionsInr: number;
  netPayInr: number;
  paymentStatus: string;
  paymentReference: string;
}

export default function PayrollPage() {
  const [payload, setPayload] = React.useState<{
    canManagePayroll: boolean;
    canRun?: boolean;
    canApprove?: boolean;
    canLock?: boolean;
    canReopen?: boolean;
    runs: PayrollRun[];
    entriesByRun: Record<string, PayrollEntry[]>;
    myPayslips: PayslipSummary[];
  } | null>(null);
  const [periodMonth, setPeriodMonth] = React.useState("2026-12");
  const [selectedRunId, setSelectedRunId] = React.useState<string>("");
  const [slipModal, setSlipModal] = React.useState<PrintablePayslip | null>(null);
  const [msg, setMsg] = React.useState("");
  const [err, setErr] = React.useState("");

  async function load() {
    const res = await fetch("/api/app/payroll", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setPayload(json);
      if (!selectedRunId && json.runs?.[0]) {
        setSelectedRunId(json.runs[0].id);
      }
    }
  }

  React.useEffect(() => {
    void load();
  }, []);

  async function runPayroll() {
    setErr("");
    setMsg("");
    const res = await fetch("/api/app/payroll/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ periodMonth }),
    });
    const json = (await res.json()) as { error?: string; runId?: string; employeeCount?: number };
    if (!res.ok) {
      setErr(json.error ?? "Payroll run failed");
    } else {
      setMsg(`Calculated ${periodMonth} payroll for ${json.employeeCount} employees.`);
      if (json.runId) setSelectedRunId(json.runId);
      await load();
    }
  }

  async function transition(runId: string, targetStatus: string) {
    setErr("");
    setMsg("");
    const reason =
      targetStatus === "REOPENED" ? "Authorized audit correction before final bank transfer" : undefined;
    const res = await fetch(`/api/app/payroll/${runId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "TRANSITION", targetStatus, reason }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErr(json.error ?? "State transition failed");
    } else {
      setMsg(`Payroll run moved to ${targetStatus}.`);
      await load();
    }
  }

  async function openPayslip(entryId: string) {
    const res = await fetch(`/api/app/payroll/payslip/${entryId}`, { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { payslip: PrintablePayslip };
      setSlipModal(json.payslip);
    }
  }

  if (!payload) {
    return <div className="py-12 text-center text-xs text-[#6B6B7B]">Loading payroll &amp; payslips...</div>;
  }

  const activeRun = payload.runs.find((r) => r.id === selectedRunId) ?? payload.runs[0] ?? null;
  const activeEntries = activeRun ? payload.entriesByRun[activeRun.id] ?? [] : [];

  return (
    <div className="pt-3 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Payroll &amp; Statutory Payslips</h1>
          <p className="text-xs text-[#6B6B7B] mt-0.5">
            PF (12% capped), ESI, Karnataka PT, New Regime TDS · Immutable once locked
          </p>
        </div>

        {payload.canRun && (
          <div className="flex items-center gap-2">
            <input
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className="rounded-full bg-white border border-[#E4E4EC] px-4 py-2 text-xs font-mono-num"
            />
            <button
              type="button"
              onClick={() => void runPayroll()}
              className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90"
            >
              <Play className="w-3.5 h-3.5" /> Run / Recalculate Payroll
            </button>
          </div>
        )}
      </div>

      {msg && <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium no-print">{msg}</div>}
      {err && <div className="rounded-2xl bg-[#FFE0E6] text-[#B3261E] px-4 py-2.5 text-xs font-medium no-print">{err}</div>}

      {/* Employee Self Payslips */}
      <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 no-print">
        <h2 className="text-base font-bold mb-3">My Payslips</h2>
        {payload.myPayslips.length === 0 ? (
          <p className="text-xs text-[#6B6B7B]">No published payslips yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {payload.myPayslips.map((ps) => (
              <div key={ps.entry_id} className="rounded-2xl bg-[#F9F9FC] border border-[#E4E4EC] p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num text-xs font-bold">{ps.period_month}</span>
                    <StatusPill tone={statusToTone(ps.payment_status)}>{ps.payment_status}</StatusPill>
                  </div>
                  <div className="text-xl font-bold font-mono-num mt-2">{formatInr(ps.net_pay_inr)}</div>
                  <div className="text-[11px] text-[#6B6B7B] font-mono-num mt-1">
                    Gross {formatInr(ps.gross_inr)} · Ded {formatInr(ps.total_deductions_inr)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void openPayslip(ps.entry_id)}
                  className="mt-3 rounded-full bg-[#0E0E12] text-white py-1.5 text-xs font-semibold hover:opacity-90"
                >
                  View &amp; Print Payslip
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Admin / Payroll Run Console */}
      {payload.canManagePayroll && (
        <section className="space-y-4 no-print">
          <div className="flex flex-wrap gap-2">
            {payload.runs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRunId(r.id)}
                className={`rounded-full px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 ${
                  activeRun?.id === r.id
                    ? "bg-[#0E0E12] text-white"
                    : "bg-white border border-[#E4E4EC] text-[#0E0E12]"
                }`}
              >
                <span className="font-mono-num">{r.period_month}</span>
                <StatusPill tone={statusToTone(r.status)}>{r.status}</StatusPill>
              </button>
            ))}
          </div>

          {activeRun && (
            <div className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E4E4EC]">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-lg font-bold font-mono-num">Payroll Run · {activeRun.period_month}</h2>
                    <StatusPill tone={statusToTone(activeRun.status)}>{activeRun.status}</StatusPill>
                    <StatusPill tone={statusToTone(activeRun.payment_status)}>
                      Pay: {activeRun.payment_status}
                    </StatusPill>
                  </div>
                  <div className="text-xs text-[#6B6B7B] font-mono-num mt-1">
                    {activeRun.employee_count} employees · Gross {formatInr(activeRun.total_gross_inr)} · Net{" "}
                    {formatInr(activeRun.total_net_inr)}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(activeRun.status === "REVIEW" || activeRun.status === "REOPENED") && payload.canApprove && (
                    <button
                      type="button"
                      onClick={() => void transition(activeRun.id, "APPROVED")}
                      className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold"
                    >
                      Approve Run
                    </button>
                  )}
                  {activeRun.status === "APPROVED" && payload.canLock && (
                    <button
                      type="button"
                      onClick={() => void transition(activeRun.id, "LOCKED")}
                      className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Lock className="w-3 h-3" /> Lock Payroll
                    </button>
                  )}
                  {activeRun.status === "LOCKED" && (
                    <button
                      type="button"
                      onClick={() => void transition(activeRun.id, "PAID")}
                      className="rounded-full bg-[#1E7A47] text-white px-4 py-1.5 text-xs font-semibold"
                    >
                      Mark Salary Paid
                    </button>
                  )}
                  {activeRun.status === "LOCKED" && payload.canReopen && (
                    <button
                      type="button"
                      onClick={() => void transition(activeRun.id, "REOPENED")}
                      className="rounded-full border border-[#E4E4EC] px-4 py-1.5 text-xs font-semibold"
                    >
                      Reopen (Audited)
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#6B6B7B] border-b border-[#E4E4EC]">
                      <th className="py-2 text-left font-medium">Employee</th>
                      <th className="py-2 text-left font-medium">Paid Days</th>
                      <th className="py-2 text-right font-medium">Gross</th>
                      <th className="py-2 text-right font-medium">PF</th>
                      <th className="py-2 text-right font-medium">PT</th>
                      <th className="py-2 text-right font-medium">TDS</th>
                      <th className="py-2 text-right font-medium">Net Pay</th>
                      <th className="py-2 text-right font-medium">Payslip</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeEntries.map((ent) => (
                      <tr key={ent.id} className="border-b border-[#E4E4EC]/60 last:border-none">
                        <td className="py-2.5">
                          <div className="font-semibold">{ent.full_name}</div>
                          <div className="text-[11px] text-[#6B6B7B] font-mono-num">{ent.employee_code}</div>
                        </td>
                        <td className="py-2.5 font-mono-num">
                          {ent.paid_days}/{ent.working_days}
                        </td>
                        <td className="py-2.5 text-right font-mono-num">{formatInr(ent.gross_inr)}</td>
                        <td className="py-2.5 text-right font-mono-num">{formatInr(ent.pf_employee_inr)}</td>
                        <td className="py-2.5 text-right font-mono-num">{formatInr(ent.pt_inr)}</td>
                        <td className="py-2.5 text-right font-mono-num">{formatInr(ent.tds_inr)}</td>
                        <td className="py-2.5 text-right font-mono-num font-bold">{formatInr(ent.net_pay_inr)}</td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void openPayslip(ent.id)}
                            className="rounded-full border border-[#E4E4EC] px-3 py-1 text-[11px] font-semibold hover:bg-[#E6E2FC]"
                          >
                            Payslip
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Printable Brand-Kit Payslip Modal */}
      {slipModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-[22px] border border-[#E4E4EC] w-full max-w-2xl overflow-hidden shadow-xl">
            <div className="bg-[#BBB2F7] px-6 py-4 flex items-center justify-between">
              <div>
                <div className="text-xs font-mono-num uppercase font-semibold">DeploriX Flow Payslip</div>
                <div className="text-lg font-bold">{slipModal.companyName}</div>
                <div className="text-xs">{slipModal.companyAddress}</div>
              </div>
              <div className="text-right">
                <div className="font-mono-num text-sm font-bold">{slipModal.periodMonth}</div>
                <StatusPill tone={statusToTone(slipModal.paymentStatus)}>{slipModal.paymentStatus}</StatusPill>
              </div>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F9F9FC] rounded-xl p-3.5 border border-[#E4E4EC]">
                <div>
                  <div className="text-[#6B6B7B]">Employee</div>
                  <div className="font-semibold">{slipModal.employeeName}</div>
                  <div className="font-mono-num text-[11px]">{slipModal.employeeCode}</div>
                </div>
                <div>
                  <div className="text-[#6B6B7B]">Role</div>
                  <div className="font-semibold">{slipModal.designation}</div>
                  <div>{slipModal.department}</div>
                </div>
                <div>
                  <div className="text-[#6B6B7B]">Bank &amp; PAN</div>
                  <div className="font-mono-num">{slipModal.accountMasked}</div>
                  <div className="font-mono-num">{slipModal.panMasked}</div>
                </div>
                <div>
                  <div className="text-[#6B6B7B]">Paid Days</div>
                  <div className="font-mono-num font-bold">
                    {slipModal.paidDays} / {slipModal.workingDays}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <div className="font-bold mb-2 pb-1 border-b border-[#E4E4EC]">Earnings</div>
                  <div className="space-y-1.5">
                    {slipModal.earnings.map((e) => (
                      <div key={e.label} className="flex justify-between">
                        <span>{e.label}</span>
                        <span className="font-mono-num font-medium">{formatInr(e.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-bold mb-2 pb-1 border-b border-[#E4E4EC]">Deductions</div>
                  <div className="space-y-1.5">
                    {slipModal.deductions.map((d) => (
                      <div key={d.label} className="flex justify-between">
                        <span>{d.label}</span>
                        <span className="font-mono-num font-medium">{formatInr(d.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#0E0E12] text-white p-4 flex items-center justify-between">
                <div>
                  <div className="text-[11px] opacity-75">Net Take-Home Pay</div>
                  <div className="text-xl font-bold font-mono-num">{formatInr(slipModal.netPayInr)}</div>
                </div>
                <div className="text-right font-mono-num text-[11px] opacity-80">
                  <div>Gross: {formatInr(slipModal.grossInr)}</div>
                  <div>Ref: {slipModal.paymentReference || "Pending"}</div>
                </div>
              </div>

              <div className="flex justify-end gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="rounded-full border border-[#E4E4EC] px-4 py-2 font-semibold inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setSlipModal(null)}
                  className="rounded-full bg-[#0E0E12] text-white px-5 py-2 font-semibold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

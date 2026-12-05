"use client";

import React from "react";
import Link from "next/link";
import { Users, ClipboardCheck, ShieldAlert } from "lucide-react";
import {
  HeroDeskIllustration,
  StatusPill,
  statusToTone,
  WeekCalendarWidget,
} from "@/components/BrandPrimitives";

interface HrPulse {
  totalActive: number;
  workingCount: number;
  onBreakCount: number;
  onLeaveCount: number;
  presentCount: number;
  presentPct: number;
  pendingApprovals: number;
  policyTitle: string;
  policyAckCount: number;
  policyCompliancePct: number;
  pendingKycDocs: number;
  pendingProbations: number;
  liveTeam: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    department: string;
    checkIn: string;
    work: string;
    status: string;
  }>;
}

interface ProbationItem {
  id: string;
  employee_code: string;
  full_name: string;
  department_name: string;
  scheduled_date: string;
  outcome: string;
}

export default function HrExecutiveDashboardPage() {
  const [pulse, setPulse] = React.useState<HrPulse | null>(null);
  const [tenantName, setTenantName] = React.useState("DEPLORIX TECH");
  const [showAll, setShowAll] = React.useState(false);
  const [denied, setDenied] = React.useState(false);
  const [probationModal, setProbationModal] = React.useState(false);
  const [probations, setProbations] = React.useState<ProbationItem[]>([]);
  const [msg, setMsg] = React.useState("");

  async function loadAll() {
    const res = await fetch("/api/app/dashboard", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as {
        session: { tenantName: string | null };
        hrPulse: HrPulse | null;
      };
      if (!json.hrPulse) {
        setDenied(true);
        return;
      }
      setPulse(json.hrPulse);
      if (json.session.tenantName) setTenantName(json.session.tenantName.toUpperCase());
    }
    const cRes = await fetch("/api/app/compliance", { cache: "no-store" });
    if (cRes.ok) {
      const cJson = (await cRes.json()) as { probationReviews: ProbationItem[] };
      setProbations(cJson.probationReviews ?? []);
    }
  }

  React.useEffect(() => {
    void loadAll();
  }, []);

  async function decideProbation(id: string, outcome: "CONFIRMED" | "EXTENDED") {
    const res = await fetch(`/api/app/probation/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        outcome,
        feedback: outcome === "CONFIRMED" ? "Strong delivery and team ownership." : "Extended by 60 days for review.",
      }),
    });
    if (res.ok) {
      setMsg(`Probation ${outcome.toLowerCase()} and confirmation letter generated.`);
      await loadAll();
    }
  }

  function exportCsv() {
    if (!pulse) return;
    const rows = [
      ["Code", "Employee", "Department", "Check-In", "Work", "Status"].join(","),
      ...pulse.liveTeam.map((m) =>
        [m.employeeCode, `"${m.fullName}"`, `"${m.department}"`, m.checkIn, m.work, m.status].join(",")
      ),
    ].join("\n");
    const blob = new Blob([rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "workforce-pulse.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (denied) {
    return (
      <div className="bg-white rounded-[22px] border border-[#E4E4EC] p-8 mt-4 text-center">
        <h1 className="text-lg font-bold">HR Admin Access Only</h1>
        <p className="text-xs text-[#6B6B7B] mt-1">
          Switch to an HR Admin account to view organization pulse and approvals.
        </p>
        <Link
          href="/app"
          className="mt-4 inline-block rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold"
        >
          Go to My Workspace
        </Link>
      </div>
    );
  }

  if (!pulse) {
    return <div className="py-12 text-center text-xs text-[#6B6B7B]">Loading HR Executive Pulse...</div>;
  }

  const displayedTeam = showAll ? pulse.liveTeam : pulse.liveTeam.slice(0, 6);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6 pt-3">
      <div className="space-y-6 min-w-0">
        {msg && (
          <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium">{msg}</div>
        )}

        {/* Lavender Hero Card */}
        <section className="bg-[#BBB2F7] rounded-[22px] p-6 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-3 mb-2.5">
              <span className="inline-flex items-center rounded-full bg-white px-3 py-0.5 text-[11px] font-mono-num font-semibold">
                HR ADMIN · {tenantName}
              </span>
              <span className="font-mono-num text-sm font-bold">{pulse.totalActive} Active</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              {pulse.workingCount} working live, {pulse.onBreakCount} on break, and{" "}
              {pulse.onLeaveCount} on approved leave today
            </h1>
            <p className="text-xs mt-1.5 text-[#0E0E12]/80">
              General Shift (11:00 AM – 08:00 PM IST) · Real-time tenant attendance ledger
            </p>
            <div className="flex flex-wrap items-center gap-2.5 mt-4">
              <Link
                href="/app/payroll"
                className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold hover:opacity-90"
              >
                Run Dec Payroll
              </Link>
              <Link
                href="/app/directory?add=1"
                className="rounded-full bg-white text-[#0E0E12] px-5 py-2 text-xs font-semibold hover:bg-[#F9F9FC]"
              >
                Add Employee
              </Link>
            </div>
          </div>
          <HeroDeskIllustration />
        </section>

        {/* Workforce Pulse KPI Tiles */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[17px] font-semibold">Workforce pulse</h2>
            <button
              type="button"
              onClick={exportCsv}
              className="text-xs font-medium text-[#6B6B7B] hover:text-[#0E0E12]"
            >
              Export HR Report
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="bg-[#BBB2F7] rounded-[18px] p-4 flex flex-col justify-between min-h-[120px]">
              <div className="flex items-center justify-between">
                <span className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center">
                  <Users className="w-3.5 h-3.5" />
                </span>
                <span className="font-mono-num text-xs font-bold">{pulse.presentPct}%</span>
              </div>
              <div className="mt-3">
                <div className="text-sm font-bold">Present Today</div>
                <div className="h-1.5 w-full rounded-full bg-black/15 mt-2 overflow-hidden">
                  <div className="h-full bg-[#0E0E12] rounded-full" style={{ width: `${pulse.presentPct}%` }} />
                </div>
                <div className="flex justify-between text-xs mt-2">
                  <span>Checked In</span>
                  <span className="font-mono-num font-semibold">
                    {pulse.presentCount} / {pulse.totalActive}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-[#FFA95C] rounded-[18px] p-4 flex flex-col justify-between min-h-[120px]">
              <div className="flex items-center justify-between">
                <span className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center">
                  <ClipboardCheck className="w-3.5 h-3.5" />
                </span>
                <span className="font-mono-num text-xs font-bold">{pulse.pendingApprovals}</span>
              </div>
              <div className="mt-3">
                <div className="text-sm font-bold">Pending Approvals</div>
                <div className="h-1.5 w-full rounded-full bg-black/15 mt-2 overflow-hidden">
                  <div className="h-full bg-[#0E0E12] rounded-full" style={{ width: "45%" }} />
                </div>
                <div className="flex justify-between text-xs mt-2">
                  <span>Leave &amp; Regularisation</span>
                  <span className="font-mono-num font-semibold">{pulse.pendingApprovals} Queued</span>
                </div>
              </div>
            </div>

            <div className="bg-[#FF7FC6] rounded-[18px] p-4 flex flex-col justify-between min-h-[120px]">
              <div className="flex items-center justify-between">
                <span className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center">
                  <ShieldAlert className="w-3.5 h-3.5" />
                </span>
                <span className="font-mono-num text-xs font-bold">{pulse.policyCompliancePct}%</span>
              </div>
              <div className="mt-3">
                <div className="text-sm font-bold">Policy Compliance</div>
                <div className="h-1.5 w-full rounded-full bg-black/15 mt-2 overflow-hidden">
                  <div
                    className="h-full bg-[#0E0E12] rounded-full"
                    style={{ width: `${pulse.policyCompliancePct}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs mt-2">
                  <span>POSH v2.1</span>
                  <span className="font-mono-num font-semibold">
                    {pulse.policyAckCount} / {pulse.totalActive}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Team Attendance Table */}
        <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[17px] font-semibold">Live team attendance</h2>
            <button
              type="button"
              onClick={() => setShowAll((s) => !s)}
              className="text-xs font-medium text-[#6B6B7B] hover:text-[#0E0E12]"
            >
              {showAll ? "Show top 6" : `View all ${pulse.totalActive}`}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#6B6B7B] border-b border-[#E4E4EC]">
                  <th className="py-2 text-left font-medium">Employee</th>
                  <th className="py-2 text-left font-medium">Department</th>
                  <th className="py-2 text-left font-medium">Check-in</th>
                  <th className="py-2 text-left font-medium">Work</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {displayedTeam.map((row) => (
                  <tr key={row.id} className="border-b border-[#E4E4EC]/60 last:border-none">
                    <td className="py-2.5 font-medium">{row.fullName}</td>
                    <td className="py-2.5 text-[#6B6B7B]">{row.department}</td>
                    <td className="py-2.5 font-mono-num">{row.checkIn}</td>
                    <td className="py-2.5 font-mono-num">{row.work}</td>
                    <td className="py-2.5 text-right">
                      <StatusPill tone={statusToTone(row.status)}>{row.status}</StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Right Column: HR Action Queue */}
      <aside className="space-y-5">
        <WeekCalendarWidget />

        <div>
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-[17px] font-semibold">HR action queue</h2>
            <Link href="/app/policies" className="text-xs text-[#6B6B7B] hover:text-[#0E0E12]">
              Vault
            </Link>
          </div>

          <div className="space-y-3">
            <div className="bg-white rounded-[18px] border border-[#E4E4EC] p-4">
              <div className="flex items-center gap-2 mb-2.5">
                <StatusPill tone="info">Verification</StatusPill>
                <StatusPill tone="warn">Documents</StatusPill>
              </div>
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold">KYC &amp; PAN Review</div>
                <div className="text-xs font-mono-num font-semibold">{pulse.pendingKycDocs} Docs</div>
              </div>
              <p className="text-xs text-[#6B6B7B] mt-1">
                New joiner identity and bank proofs awaiting HR verification.
              </p>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[11px] text-[#6B6B7B]">Private Vault</span>
                <Link
                  href="/app/policies"
                  className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold"
                >
                  Review Docs
                </Link>
              </div>
            </div>

            <div className="bg-white rounded-[18px] border border-[#E4E4EC] p-4">
              <div className="flex items-center gap-2 mb-2.5">
                <StatusPill tone="warn">Probation</StatusPill>
                <StatusPill tone="ok">Due Soon</StatusPill>
              </div>
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold">Probation Reviews</div>
                <div className="text-xs font-mono-num font-semibold">{pulse.pendingProbations} Due</div>
              </div>
              <p className="text-xs text-[#6B6B7B] mt-1">
                6-month confirmation assessments scheduled for 11 Dec 2026.
              </p>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[11px] text-[#6B6B7B]">Reminder Active</span>
                <button
                  type="button"
                  onClick={() => setProbationModal(true)}
                  className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold"
                >
                  Start Review
                </button>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Probation Review Modal */}
      {probationModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-[22px] border border-[#E4E4EC] p-6 w-full max-w-lg space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Probation &amp; Confirmation Reviews</h3>
              <button
                type="button"
                onClick={() => setProbationModal(false)}
                className="text-xs text-[#6B6B7B] hover:text-[#0E0E12]"
              >
                Close
              </button>
            </div>
            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {probations.map((pr) => (
                <div
                  key={pr.id}
                  className="rounded-2xl bg-[#F9F9FC] border border-[#E4E4EC] p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-semibold">
                      {pr.full_name} ({pr.employee_code})
                    </div>
                    <div className="text-[#6B6B7B] font-mono-num text-[11px]">
                      {pr.department_name} · Scheduled {pr.scheduled_date}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill tone={statusToTone(pr.outcome)}>{pr.outcome}</StatusPill>
                    {pr.outcome === "PENDING" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void decideProbation(pr.id, "CONFIRMED")}
                          className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => void decideProbation(pr.id, "EXTENDED")}
                          className="rounded-full border border-[#E4E4EC] px-3 py-1 text-[11px] font-semibold"
                        >
                          Extend
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

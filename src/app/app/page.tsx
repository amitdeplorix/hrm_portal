"use client";

import React from "react";
import Link from "next/link";
import { Calendar, Clock, FileCheck2 } from "lucide-react";
import {
  formatInr,
  HeroDeskIllustration,
  PayslipCardIllustration,
  PolicyCardIllustration,
  StatusPill,
  WeekCalendarWidget,
} from "@/components/BrandPrimitives";
import { LiveShiftTimer } from "@/components/LiveShiftTimer";

interface DashboardPayload {
  session: {
    fullName: string;
    role: string;
    tenantName: string | null;
    employeeCode: string | null;
  };
  selfAttendance: {
    employeeCode: string;
    fullName: string;
    shiftName: string;
    shiftStart: string;
    shiftEnd: string;
    state: "NOT_STARTED" | "WORKING" | "ON_BREAK" | "COMPLETED";
    firstCheckInDisplay: string;
    workMs: number;
    breakMs: number;
    breakDisplay: string;
    activeWorkSegmentStartMs: number | null;
    baseCompletedWorkMs: number;
  } | null;
  leaveBalances: Array<{
    code: string;
    name: string;
    colorToken: string;
    allocated: number;
    used: number;
    available: number;
  }>;
  pendingPolicies: Array<{
    id: string;
    title: string;
    dueDate: string;
    isMandatory: boolean;
  }>;
  latestPayslip: {
    entryId: string;
    periodMonth: string;
    netPayInr: number;
    paymentStatus: string;
  } | null;
  pendingAssets: Array<{
    id: string;
    assetCode: string;
    name: string;
    category: string;
    dueDate: string;
    handoverStatus: string;
  }>;
  holidays: Array<{
    id: string;
    name: string;
    holiday_date: string;
    holiday_type: string;
    is_mandatory: number;
    location_scope: string;
  }>;
  announcements: Array<{ id: string; title: string; body: string; created_at: string }>;
}

export default function EmployeeDashboardPage() {
  const [data, setData] = React.useState<DashboardPayload | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState("");
  const [esignModalAsset, setEsignModalAsset] = React.useState<DashboardPayload["pendingAssets"][number] | null>(null);
  const [signerName, setSignerName] = React.useState("");

  async function load() {
    const res = await fetch("/api/app/dashboard", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as DashboardPayload;
      setData(json);
      if (json.session?.fullName && !signerName) {
        setSignerName(json.session.fullName);
      }
    }
  }

  React.useEffect(() => {
    void load();
  }, []);

  async function punch(eventType: "CHECK_IN" | "BREAK_START" | "BREAK_END" | "CHECK_OUT") {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/app/attendance/punch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType,
          idempotencyKey: `dash-${eventType}-${Date.now()}`,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMsg(json.error ?? "Action failed");
      } else {
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  async function ackPolicy(policyId: string) {
    setBusy(true);
    const res = await fetch(`/api/app/policies/${policyId}/acknowledge`, { method: "POST" });
    if (res.ok) {
      setMsg("Policy acknowledged and recorded in audit log.");
      await load();
    }
    setBusy(false);
  }

  async function submitEsign(e: React.FormEvent) {
    e.preventDefault();
    if (!esignModalAsset) return;
    setBusy(true);
    const res = await fetch(`/api/app/assets/${esignModalAsset.id}/esign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signerName }),
    });
    if (res.ok) {
      setEsignModalAsset(null);
      setMsg(`Asset ${esignModalAsset.assetCode} handover signed.`);
      await load();
    }
    setBusy(false);
  }

  if (!data) {
    return (
      <div className="py-12 text-center text-xs text-[#6B6B7B]">Loading your workspace...</div>
    );
  }

  const att = data.selfAttendance;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6 pt-3">
      {/* Main Left Column */}
      <div className="space-y-6 min-w-0">
        {msg && (
          <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium">
            {msg}
          </div>
        )}

        {/* Lavender Hero Status Card */}
        <section className="bg-[#BBB2F7] rounded-[22px] p-6 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3 mb-2.5">
              <span className="inline-flex items-center rounded-full bg-white px-3 py-0.5 text-[11px] font-mono-num font-semibold">
                {att ? att.state.replace("_", " ") : "READY"} · IST
              </span>
              {att && (
                <span className="text-xl font-bold">
                  <LiveShiftTimer
                    state={att.state}
                    baseCompletedWorkMs={att.baseCompletedWorkMs}
                    activeWorkSegmentStartMs={att.activeWorkSegmentStartMs}
                    initialWorkMs={att.workMs}
                  />
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-tight">
              {att?.shiftName ?? "General Shift"} active for {data.session.fullName}{" "}
              {data.session.employeeCode ? `(${data.session.employeeCode})` : ""}
            </h1>
            <p className="text-xs mt-1.5 text-[#0E0E12]/80">
              Checked in at {att?.firstCheckInDisplay ?? "—"} · Total break{" "}
              {att?.breakDisplay ?? "00h 00m"} · Shift ends 08:00 PM
            </p>

            <div className="flex flex-wrap items-center gap-2.5 mt-4">
              {att?.state === "NOT_STARTED" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void punch("CHECK_IN")}
                  className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  Check In
                </button>
              )}
              {att?.state === "WORKING" && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void punch("BREAK_START")}
                    className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    Start Break
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void punch("CHECK_OUT")}
                    className="rounded-full bg-white text-[#0E0E12] px-5 py-2 text-xs font-semibold hover:bg-[#F9F9FC] disabled:opacity-50"
                  >
                    End Day
                  </button>
                </>
              )}
              {att?.state === "ON_BREAK" && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void punch("BREAK_END")}
                    className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    Resume Work
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void punch("CHECK_OUT")}
                    className="rounded-full bg-white text-[#0E0E12] px-5 py-2 text-xs font-semibold hover:bg-[#F9F9FC] disabled:opacity-50"
                  >
                    End Day
                  </button>
                </>
              )}
              {att?.state === "COMPLETED" && (
                <Link
                  href="/app/attendance"
                  className="rounded-full bg-white text-[#0E0E12] px-5 py-2 text-xs font-semibold"
                >
                  Shift Completed · View Log
                </Link>
              )}
            </div>
          </div>

          <HeroDeskIllustration />
        </section>

        {/* Your leave & attendance */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[17px] font-semibold">Your leave &amp; attendance</h2>
            <Link href="/app/leave" className="text-xs font-medium text-[#6B6B7B] hover:text-[#0E0E12]">
              Apply Leave
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {data.leaveBalances.map((lb, idx) => {
              const bg =
                idx === 0 ? "bg-[#BBB2F7]" : idx === 1 ? "bg-[#FFA95C]" : "bg-[#FF7FC6]";
              const pct = lb.allocated > 0 ? Math.round((lb.available / lb.allocated) * 100) : 0;
              return (
                <div key={lb.code} className={`${bg} rounded-[18px] p-4 flex flex-col justify-between min-h-[118px]`}>
                  <div className="flex items-center justify-between">
                    <span className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center">
                      <Calendar className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-xs font-medium text-[#0E0E12]/70">···</span>
                  </div>
                  <div className="mt-3">
                    <div className="text-sm font-bold">{lb.name}</div>
                    <div className="h-1.5 w-full rounded-full bg-black/15 mt-2 overflow-hidden">
                      <div className="h-full bg-[#0E0E12] rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex items-center justify-between mt-2 text-xs">
                      <span>Available</span>
                      <span className="font-mono-num font-semibold">
                        {String(lb.available).padStart(2, "0")} / {String(lb.allocated).padStart(2, "0")}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Policies & payslips for you */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[17px] font-semibold">Policies &amp; payslips for you</h2>
            <Link href="/app/policies" className="text-xs font-medium text-[#6B6B7B] hover:text-[#0E0E12]">
              View All
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Policy Card */}
            <div className="bg-white rounded-[18px] border border-[#E4E4EC] p-4 flex flex-col justify-between">
              <div>
                <PolicyCardIllustration />
                <div className="mt-3 text-sm font-semibold">
                  {data.pendingPolicies[0]?.title ?? "POSH Policy v2.1: Annual Acknowledgement"}
                </div>
                <div className="flex items-center justify-between mt-1.5 text-xs text-[#6B6B7B]">
                  <span>
                    {data.pendingPolicies[0]
                      ? `Mandatory · Due ${data.pendingPolicies[0].dueDate}`
                      : "All mandatory policies acknowledged"}
                  </span>
                </div>
              </div>
              <div className="mt-3">
                {data.pendingPolicies[0] ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void ackPolicy(data.pendingPolicies[0].id)}
                    className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold hover:opacity-90"
                  >
                    Review &amp; Acknowledge
                  </button>
                ) : (
                  <StatusPill tone="ok">100% Compliant</StatusPill>
                )}
              </div>
            </div>

            {/* Payslip Card */}
            <div className="bg-white rounded-[18px] border border-[#E4E4EC] p-4 flex flex-col justify-between">
              <div>
                <PayslipCardIllustration />
                <div className="mt-3 text-sm font-semibold">
                  {data.latestPayslip
                    ? `${data.latestPayslip.periodMonth} Payslip & Tax Summary`
                    : "Payslip & Tax Summary"}
                </div>
                <div className="mt-1.5 text-xs text-[#6B6B7B]">
                  {data.latestPayslip ? (
                    <span className="font-mono-num">
                      Net Pay {formatInr(data.latestPayslip.netPayInr)} · {data.latestPayslip.paymentStatus}
                    </span>
                  ) : (
                    "No payslip published yet"
                  )}
                </div>
              </div>
              <div className="mt-3">
                <Link
                  href="/app/payroll"
                  className="inline-block rounded-full bg-white border border-[#E4E4EC] px-4 py-1.5 text-xs font-semibold hover:bg-[#E6E2FC]"
                >
                  Open Payslips
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Right Column */}
      <aside className="space-y-5">
        <WeekCalendarWidget />

        <div>
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-[17px] font-semibold">Upcoming &amp; tasks</h2>
            <Link href="/app/requests" className="text-xs text-[#6B6B7B] hover:text-[#0E0E12]">
              All tasks
            </Link>
          </div>

          <div className="space-y-3">
            {/* Holiday Card */}
            {data.holidays[0] && (
              <div className="bg-white rounded-[18px] border border-[#E4E4EC] p-4">
                <div className="flex items-center gap-2 mb-2.5">
                  <StatusPill tone="info">Mandatory</StatusPill>
                  <StatusPill tone="ok">{data.holidays[0].holiday_type}</StatusPill>
                </div>
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold">{data.holidays[0].name}</div>
                  <div className="text-xs font-mono-num font-semibold">{data.holidays[0].holiday_date}</div>
                </div>
                <p className="text-xs text-[#6B6B7B] mt-1">
                  Company-wide holiday across all DeploriX offices in India.
                </p>
                <div className="flex items-center gap-3 text-[11px] text-[#6B6B7B] mt-2.5">
                  <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> All Day</span>
                  <span>{data.holidays[0].location_scope}</span>
                </div>
                <div className="mt-3 flex justify-end">
                  <Link
                    href="/app/leave"
                    className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold"
                  >
                    View Calendar
                  </Link>
                </div>
              </div>
            )}

            {/* Asset Handover E-Sign Card */}
            {data.pendingAssets.map((a) => (
              <div key={a.id} className="bg-white rounded-[18px] border border-[#E4E4EC] p-4">
                <div className="flex items-center gap-2 mb-2.5">
                  <StatusPill tone="warn">Pending</StatusPill>
                  <StatusPill tone="info">E-Sign</StatusPill>
                </div>
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold">Laptop Handover</div>
                  <div className="text-xs font-mono-num font-semibold">{a.assetCode}</div>
                </div>
                <p className="text-xs text-[#6B6B7B] mt-1">
                  Review and sign the asset handover agreement for your {a.name}.
                </p>
                <div className="flex items-center gap-3 text-[11px] text-[#6B6B7B] mt-2.5">
                  <span className="inline-flex items-center gap-1">
                    <FileCheck2 className="w-3 h-3" /> Due {a.dueDate}
                  </span>
                  <span>{a.category}</span>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setEsignModalAsset(a)}
                    className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold hover:opacity-90"
                  >
                    Sign Document
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* Asset E-Sign Modal */}
      {esignModalAsset && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={submitEsign}
            className="bg-white rounded-[22px] border border-[#E4E4EC] p-6 w-full max-w-md space-y-4"
          >
            <h3 className="text-lg font-bold">E-Sign Asset Handover ({esignModalAsset.assetCode})</h3>
            <p className="text-xs text-[#6B6B7B]">
              By typing your full legal name below, you confirm receipt and custody of{" "}
              <b>{esignModalAsset.name}</b>. This action is timestamped in the audit log.
            </p>
            <input
              required
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
              placeholder="Full Legal Name"
              className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEsignModalAsset(null)}
                className="rounded-full border border-[#E4E4EC] px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold"
              >
                Confirm E-Signature
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

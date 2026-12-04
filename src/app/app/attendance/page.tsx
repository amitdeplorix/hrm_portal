"use client";

import React from "react";
import { Clock, Coffee, CheckCircle2 } from "lucide-react";
import { HeroDeskIllustration, StatusPill, statusToTone, WeekCalendarWidget } from "@/components/BrandPrimitives";
import { LiveShiftTimer } from "@/components/LiveShiftTimer";

interface AttendancePayload {
  workDate: string;
  shift: { name: string; startTime: string; endTime: string };
  today: {
    state: "NOT_STARTED" | "WORKING" | "ON_BREAK" | "COMPLETED";
    firstCheckIn: string;
    workMs: number;
    breakMs: number;
    activeWorkSegmentStartMs: number | null;
    baseCompletedWorkMs: number;
    timeline: Array<{
      id: string;
      label: string;
      eventType: string;
      occurredAt: string;
      displayTime: string;
      dotColor: "ink" | "orange" | "lavender" | "green";
    }>;
  };
  monthSummary: {
    month: string;
    totalWorkPct: number;
    monthToDateDisplay: string;
    totalBreaksCount: number;
    avgBreakDisplay: string;
    onTimeRatePct: number;
    lateArrivals: number;
  };
  dailyLogs: Array<{
    workDate: string;
    checkIn: string;
    breaks: string;
    netWork: string;
    checkOut: string;
    status: string;
  }>;
  corrections: Array<{
    id: string;
    full_name: string;
    employee_code: string;
    work_date: string;
    requested_check_in: string;
    requested_check_out: string;
    reason: string;
    status: string;
  }>;
}

export default function AttendancePage() {
  const [data, setData] = React.useState<AttendancePayload | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [showCorrModal, setShowCorrModal] = React.useState(false);
  const [corrForm, setCorrForm] = React.useState({
    workDate: "2026-12-03",
    requestedCheckIn: "11:00",
    requestedCheckOut: "20:00",
    reason: "",
  });

  async function load() {
    const res = await fetch("/api/app/attendance", { cache: "no-store" });
    if (res.ok) {
      setData((await res.json()) as AttendancePayload);
    }
  }

  React.useEffect(() => {
    void load();
  }, []);

  async function punch(eventType: "CHECK_IN" | "BREAK_START" | "BREAK_END" | "CHECK_OUT") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/app/attendance/punch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType,
          idempotencyKey: `att-${eventType}-${Date.now()}`,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) setError(json.error ?? "Punch failed");
      else await load();
    } finally {
      setBusy(false);
    }
  }

  async function submitCorrection(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/app/attendance/corrections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corrForm),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error ?? "Failed to submit correction");
    } else {
      setShowCorrModal(false);
      setCorrForm({ ...corrForm, reason: "" });
      await load();
    }
    setBusy(false);
  }

  async function decideCorrection(id: string, decision: "APPROVED" | "REJECTED") {
    await fetch(`/api/app/attendance/corrections/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reviewNote: `Reviewed by HR` }),
    });
    await load();
  }

  if (!data) {
    return <div className="py-12 text-center text-xs text-[#6B6B7B]">Loading attendance tracker...</div>;
  }

  const dotMap = {
    ink: "bg-[#0E0E12]",
    orange: "bg-[#FFA95C]",
    lavender: "bg-[#BBB2F7]",
    green: "bg-[#1E7A47]",
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6 pt-3">
      <div className="space-y-6 min-w-0">
        {error && (
          <div className="rounded-2xl bg-[#FFE0E6] text-[#B3261E] px-4 py-2.5 text-xs font-medium">
            {error}
          </div>
        )}

        {/* Lavender Hero Tracker */}
        <section className="bg-[#BBB2F7] rounded-[22px] p-6 flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <span className="rounded-full bg-white px-3 py-0.5 text-[11px] font-mono-num font-semibold">
                {data.today.state.replace("_", " ")} · {data.workDate}
              </span>
              <span className="text-xl font-bold">
                <LiveShiftTimer
                  state={data.today.state}
                  baseCompletedWorkMs={data.today.baseCompletedWorkMs}
                  activeWorkSegmentStartMs={data.today.activeWorkSegmentStartMs}
                  initialWorkMs={data.today.workMs}
                />
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Live Attendance &amp; Break Tracker</h1>
            <p className="text-xs mt-1 text-[#0E0E12]/80">
              {data.shift.name} ({data.shift.startTime} – {data.shift.endTime} IST) · Check-in{" "}
              {data.today.firstCheckIn} · Multiple breaks supported
            </p>
            <div className="flex flex-wrap gap-2.5 mt-4">
              {data.today.state === "NOT_STARTED" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void punch("CHECK_IN")}
                  className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold"
                >
                  Check In
                </button>
              )}
              {data.today.state === "WORKING" && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void punch("BREAK_START")}
                    className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold"
                  >
                    Start Break
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void punch("CHECK_OUT")}
                    className="rounded-full bg-white text-[#0E0E12] px-5 py-2 text-xs font-semibold"
                  >
                    End Day
                  </button>
                </>
              )}
              {data.today.state === "ON_BREAK" && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void punch("BREAK_END")}
                    className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold"
                  >
                    Resume Work
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void punch("CHECK_OUT")}
                    className="rounded-full bg-white text-[#0E0E12] px-5 py-2 text-xs font-semibold"
                  >
                    End Day
                  </button>
                </>
              )}
              {data.today.state === "COMPLETED" && (
                <StatusPill tone="ok">Day Checked Out</StatusPill>
              )}
            </div>
          </div>
          <HeroDeskIllustration />
        </section>

        {/* Monthly Summary Tiles */}
        <section>
          <h2 className="text-[17px] font-semibold mb-3">December attendance summary</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="bg-[#BBB2F7] rounded-[18px] p-4 min-h-[118px] flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center">
                  <Clock className="w-3.5 h-3.5" />
                </span>
                <span className="font-mono-num text-xs font-bold">{data.monthSummary.totalWorkPct}%</span>
              </div>
              <div>
                <div className="text-sm font-bold">Total Work</div>
                <div className="h-1.5 w-full rounded-full bg-black/15 mt-2 overflow-hidden">
                  <div
                    className="h-full bg-[#0E0E12] rounded-full"
                    style={{ width: `${data.monthSummary.totalWorkPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs mt-2">
                  <span>Month to Date</span>
                  <span className="font-mono-num font-semibold">{data.monthSummary.monthToDateDisplay}</span>
                </div>
              </div>
            </div>

            <div className="bg-[#FFA95C] rounded-[18px] p-4 min-h-[118px] flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center">
                  <Coffee className="w-3.5 h-3.5" />
                </span>
                <span className="font-mono-num text-xs font-bold">{data.monthSummary.totalBreaksCount} Breaks</span>
              </div>
              <div>
                <div className="text-sm font-bold">Break Duration</div>
                <div className="h-1.5 w-full rounded-full bg-black/15 mt-2 overflow-hidden">
                  <div className="h-full bg-[#0E0E12] rounded-full w-3/5" />
                </div>
                <div className="flex justify-between text-xs mt-2">
                  <span>Avg Daily</span>
                  <span className="font-mono-num font-semibold">{data.monthSummary.avgBreakDisplay}</span>
                </div>
              </div>
            </div>

            <div className="bg-[#FF7FC6] rounded-[18px] p-4 min-h-[118px] flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </span>
                <span className="font-mono-num text-xs font-bold">{data.monthSummary.onTimeRatePct}%</span>
              </div>
              <div>
                <div className="text-sm font-bold">On-Time Rate</div>
                <div className="h-1.5 w-full rounded-full bg-black/15 mt-2 overflow-hidden">
                  <div
                    className="h-full bg-[#0E0E12] rounded-full"
                    style={{ width: `${data.monthSummary.onTimeRatePct}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs mt-2">
                  <span>Late Arrivals</span>
                  <span className="font-mono-num font-semibold">{data.monthSummary.lateArrivals} Days</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Attendance Log Table */}
        <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[17px] font-semibold">Attendance log</h2>
            <button
              type="button"
              onClick={() => setShowCorrModal(true)}
              className="rounded-full border border-[#E4E4EC] px-4 py-1.5 text-xs font-semibold hover:bg-[#E6E2FC]"
            >
              Request Correction
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#6B6B7B] border-b border-[#E4E4EC]">
                  <th className="py-2 text-left font-medium">Date</th>
                  <th className="py-2 text-left font-medium">Check-in</th>
                  <th className="py-2 text-left font-medium">Breaks</th>
                  <th className="py-2 text-left font-medium">Net Work</th>
                  <th className="py-2 text-left font-medium">Check-out</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.dailyLogs.map((row) => (
                  <tr key={row.workDate} className="border-b border-[#E4E4EC]/60 last:border-none">
                    <td className="py-2.5 font-mono-num font-medium">{row.workDate}</td>
                    <td className="py-2.5 font-mono-num">{row.checkIn}</td>
                    <td className="py-2.5 font-mono-num">{row.breaks}</td>
                    <td className="py-2.5 font-mono-num font-semibold">{row.netWork}</td>
                    <td className="py-2.5 font-mono-num">{row.checkOut}</td>
                    <td className="py-2.5 text-right">
                      <StatusPill tone={statusToTone(row.status)}>{row.status}</StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {data.corrections.length > 0 && (
          <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5">
            <h3 className="text-sm font-semibold mb-3">Regularisation &amp; correction requests</h3>
            <div className="space-y-2">
              {data.corrections.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F1F1F5] px-4 py-3 text-xs"
                >
                  <div>
                    <div className="font-semibold">
                      {c.full_name} ({c.employee_code}) · {c.work_date}
                    </div>
                    <div className="text-[#6B6B7B]">
                      {c.requested_check_in} – {c.requested_check_out} · {c.reason}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill tone={statusToTone(c.status)}>{c.status}</StatusPill>
                    {c.status === "PENDING" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void decideCorrection(c.id, "APPROVED")}
                          className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void decideCorrection(c.id, "REJECTED")}
                          className="rounded-full bg-white border border-[#E4E4EC] px-3 py-1 text-[11px] font-semibold"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Right Column: Calendar + Immutable Event Log */}
      <aside className="space-y-5">
        <WeekCalendarWidget />

        <div className="bg-white rounded-[18px] border border-[#E4E4EC] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold">Today&apos;s event log</h2>
            <StatusPill tone="info">Immutable</StatusPill>
          </div>
          {data.today.timeline.length === 0 ? (
            <p className="text-xs text-[#6B6B7B]">No events recorded today yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.today.timeline.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between rounded-xl bg-[#F9F9FC] border border-[#E4E4EC] px-3 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-2 h-2 rounded-full ${dotMap[ev.dotColor]}`} />
                    <span className="font-medium">{ev.label}</span>
                  </div>
                  <span className="font-mono-num text-[#6B6B7B]">{ev.displayTime}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Request Correction Modal */}
      {showCorrModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={submitCorrection}
            className="bg-white rounded-[22px] border border-[#E4E4EC] p-6 w-full max-w-md space-y-3.5"
          >
            <h3 className="text-lg font-bold">Request Attendance Correction</h3>
            <div>
              <label className="block text-xs font-medium mb-1">Work Date</label>
              <input
                type="date"
                required
                value={corrForm.workDate}
                onChange={(e) => setCorrForm({ ...corrForm, workDate: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Check-In (IST)</label>
                <input
                  type="time"
                  required
                  value={corrForm.requestedCheckIn}
                  onChange={(e) => setCorrForm({ ...corrForm, requestedCheckIn: e.target.value })}
                  className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Check-Out (IST)</label>
                <input
                  type="time"
                  required
                  value={corrForm.requestedCheckOut}
                  onChange={(e) => setCorrForm({ ...corrForm, requestedCheckOut: e.target.value })}
                  className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Reason</label>
              <textarea
                required
                minLength={5}
                value={corrForm.reason}
                onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })}
                placeholder="Explain missed punch or client visit..."
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCorrModal(false)}
                className="rounded-full border border-[#E4E4EC] px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold"
              >
                Submit Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

"use client";

import React from "react";
import { StatusPill, statusToTone } from "@/components/BrandPrimitives";

interface LeavePayload {
  leaveTypes: Array<{ id: string; code: string; name: string; annual_quota: number; paid: number }>;
  balances: Array<{
    id: string;
    leave_type_id: string;
    code: string;
    name: string;
    allocated: number;
    used: number;
    pending: number;
  }>;
  requests: Array<{
    id: string;
    full_name: string;
    employee_code: string;
    department_name: string;
    leave_type_name: string;
    start_date: string;
    end_date: string;
    days_count: number;
    reason: string;
    status: string;
  }>;
  holidays: Array<{
    id: string;
    name: string;
    holiday_date: string;
    holiday_type: string;
    is_mandatory: number;
    location_scope: string;
  }>;
  canApprove: boolean;
}

export default function LeavePage() {
  const [data, setData] = React.useState<LeavePayload | null>(null);
  const [form, setForm] = React.useState({
    leaveTypeId: "",
    startDate: "2026-12-16",
    endDate: "2026-12-16",
    isHalfDay: false,
    reason: "",
  });
  const [msg, setMsg] = React.useState("");
  const [err, setErr] = React.useState("");

  async function load() {
    const res = await fetch("/api/app/leave", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as LeavePayload;
      setData(json);
      if (!form.leaveTypeId && json.leaveTypes[0]) {
        setForm((f) => ({ ...f, leaveTypeId: json.leaveTypes[0].id }));
      }
    }
  }

  React.useEffect(() => {
    void load();
  }, []);

  async function applyLeave(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    const res = await fetch("/api/app/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const json = (await res.json()) as { error?: string; daysCount?: number };
    if (!res.ok) {
      setErr(json.error ?? "Failed to apply leave");
    } else {
      setMsg(`Leave request submitted (${json.daysCount} day(s)).`);
      setForm((f) => ({ ...f, reason: "" }));
      await load();
    }
  }

  async function decide(id: string, decision: "APPROVED" | "REJECTED") {
    setErr("");
    const res = await fetch(`/api/app/leave/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        rejectionReason: decision === "REJECTED" ? "Schedule conflict" : "",
      }),
    });
    if (res.ok) {
      setMsg(`Leave request ${decision.toLowerCase()}.`);
      await load();
    }
  }

  if (!data) {
    return <div className="py-12 text-center text-xs text-[#6B6B7B]">Loading leave &amp; holidays...</div>;
  }

  return (
    <div className="pt-3 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Leave &amp; Holiday Calendar</h1>
        <p className="text-xs text-[#6B6B7B] mt-0.5">
          Balances update atomically on approval and feed unpaid days into payroll.
        </p>
      </div>

      {msg && <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium">{msg}</div>}
      {err && <div className="rounded-2xl bg-[#FFE0E6] text-[#B3261E] px-4 py-2.5 text-xs font-medium">{err}</div>}

      {/* Leave Balances */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
        {data.balances.map((b, idx) => {
          const bg =
            idx === 0 ? "bg-[#BBB2F7]" : idx === 1 ? "bg-[#FFA95C]" : idx === 2 ? "bg-[#FF7FC6]" : "bg-white border border-[#E4E4EC]";
          const avail = Math.max(0, b.allocated - b.used - b.pending);
          return (
            <div key={b.id} className={`${bg} rounded-[18px] p-4`}>
              <div className="text-xs font-medium">{b.name}</div>
              <div className="text-2xl font-bold font-mono-num mt-1">
                {avail} <span className="text-xs font-normal">/ {b.allocated}</span>
              </div>
              <div className="text-[11px] mt-1 opacity-80 font-mono-num">
                Used {b.used} · Pending {b.pending}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-6 items-start">
        {/* Apply Leave Form */}
        <form onSubmit={applyLeave} className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-3.5">
          <h2 className="text-base font-bold">Apply for Leave</h2>
          <div>
            <label className="block text-xs font-medium mb-1">Leave Type</label>
            <select
              value={form.leaveTypeId}
              onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}
              className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs bg-white"
            >
              {data.leaveTypes.map((lt) => (
                <option key={lt.id} value={lt.id}>
                  {lt.name} ({lt.code})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Start Date</label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">End Date</label>
              <input
                type="date"
                required
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={form.isHalfDay}
              onChange={(e) => setForm({ ...form, isHalfDay: e.target.checked })}
            />
            Half-day leave (0.5 day)
          </label>
          <div>
            <label className="block text-xs font-medium mb-1">Reason</label>
            <textarea
              required
              minLength={3}
              rows={3}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="Reason for leave..."
              className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-full bg-[#0E0E12] text-white py-2.5 text-xs font-semibold hover:opacity-90"
          >
            Submit Leave Request
          </button>
        </form>

        {/* Requests & Holidays */}
        <div className="space-y-6">
          <div className="bg-white rounded-[20px] border border-[#E4E4EC] p-5">
            <h2 className="text-base font-bold mb-3">
              {data.canApprove ? "Team & Organization Leave Queue" : "My Leave Requests"}
            </h2>
            <div className="space-y-2.5">
              {data.requests.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl bg-[#F9F9FC] border border-[#E4E4EC] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-semibold">
                      {r.full_name} ({r.employee_code}) · {r.leave_type_name}
                    </div>
                    <div className="text-[#6B6B7B] font-mono-num mt-0.5">
                      {r.start_date} → {r.end_date} ({r.days_count}d) · {r.reason}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill tone={statusToTone(r.status)}>{r.status}</StatusPill>
                    {data.canApprove && r.status === "PENDING" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void decide(r.id, "APPROVED")}
                          className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void decide(r.id, "REJECTED")}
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
          </div>

          <div className="bg-white rounded-[20px] border border-[#E4E4EC] p-5">
            <h2 className="text-base font-bold mb-3">Company Holidays (2026–2027)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {data.holidays.map((h) => (
                <div key={h.id} className="rounded-2xl bg-[#F1F1F5] p-3.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold">{h.name}</div>
                    <div className="text-[#6B6B7B]">{h.location_scope}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-num font-semibold">{h.holiday_date}</div>
                    <StatusPill tone="info">{h.holiday_type}</StatusPill>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

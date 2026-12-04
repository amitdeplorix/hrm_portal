"use client";

import React from "react";
import { formatInr, StatusPill, statusToTone } from "@/components/BrandPrimitives";

interface CompliancePayload {
  permissions: {
    canProbation: boolean;
    canExpenseApprove: boolean;
  };
  assets: Array<{
    id: string;
    asset_code: string;
    name: string;
    category: string;
    serial_number: string;
    handover_status: string;
    due_date: string;
    full_name: string | null;
  }>;
  probationReviews: Array<{
    id: string;
    employee_code: string;
    full_name: string;
    department_name: string;
    scheduled_date: string;
    outcome: string;
    manager_feedback: string;
  }>;
  expenses: Array<{
    id: string;
    full_name: string;
    employee_code: string;
    category: string;
    amount_inr: number;
    expense_date: string;
    description: string;
    status: string;
  }>;
  tickets: Array<{
    id: string;
    ticket_code: string;
    full_name: string;
    category: string;
    subject: string;
    priority: string;
    status: string;
  }>;
}

export default function AssetsAndRequestsPage() {
  const [data, setData] = React.useState<CompliancePayload | null>(null);
  const [expForm, setExpForm] = React.useState({
    category: "Travel & Meals",
    amountInr: 1200,
    expenseDate: "2026-12-04",
    description: "",
  });
  const [tktForm, setTktForm] = React.useState({
    category: "HR Support",
    subject: "",
    description: "",
    priority: "MEDIUM" as const,
  });
  const [msg, setMsg] = React.useState("");

  async function load() {
    const res = await fetch("/api/app/compliance", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as CompliancePayload);
  }

  React.useEffect(() => {
    void load();
  }, []);

  async function signAsset(id: string) {
    const res = await fetch(`/api/app/assets/${id}/esign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signerName: "Kiran Shetty" }),
    });
    if (res.ok) {
      setMsg("Asset handover e-signed.");
      await load();
    }
  }

  async function confirmProbation(id: string, outcome: "CONFIRMED" | "EXTENDED") {
    const res = await fetch(`/api/app/probation/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        outcome,
        feedback: outcome === "CONFIRMED" ? "Strong delivery and team ownership." : "Extended by 60 days for review.",
      }),
    });
    if (res.ok) {
      setMsg(`Probation ${outcome.toLowerCase()} and letter generated.`);
      await load();
    }
  }

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/app/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(expForm),
    });
    if (res.ok) {
      setExpForm({ ...expForm, description: "" });
      setMsg("Expense claim submitted.");
      await load();
    }
  }

  async function decideExpense(id: string, status: "APPROVED" | "REJECTED") {
    await fetch(`/api/app/expenses/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await load();
  }

  async function submitTicket(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/app/helpdesk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tktForm),
    });
    if (res.ok) {
      setTktForm({ ...tktForm, subject: "", description: "" });
      setMsg("Helpdesk ticket raised.");
      await load();
    }
  }

  if (!data) {
    return <div className="py-12 text-center text-xs text-[#6B6B7B]">Loading assets &amp; requests...</div>;
  }

  return (
    <div className="pt-3 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Assets, Probation, Expenses &amp; Helpdesk</h1>
        <p className="text-xs text-[#6B6B7B] mt-0.5">
          IT asset e-signatures, confirmation assessments, expense approvals, and employee support.
        </p>
      </div>

      {msg && <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium">{msg}</div>}

      {/* Assets & Probation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-3">
          <h2 className="text-base font-bold">Assigned Assets &amp; Handover E-Sign</h2>
          {data.assets.length === 0 ? (
            <p className="text-xs text-[#6B6B7B]">No assets assigned.</p>
          ) : (
            data.assets.map((a) => (
              <div key={a.id} className="rounded-2xl bg-[#F9F9FC] border border-[#E4E4EC] p-4 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">
                    {a.name} · <span className="font-mono-num">{a.asset_code}</span>
                  </div>
                  <div className="text-[#6B6B7B] font-mono-num text-[11px]">
                    Serial: {a.serial_number} · {a.full_name ?? "Unassigned"}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill tone={statusToTone(a.handover_status)}>{a.handover_status}</StatusPill>
                  {a.handover_status === "PENDING_ESIGN" && (
                    <button
                      type="button"
                      onClick={() => void signAsset(a.id)}
                      className="rounded-full bg-[#0E0E12] text-white px-3.5 py-1.5 text-[11px] font-semibold"
                    >
                      E-Sign
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>

        {data.permissions.canProbation && (
          <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-3">
            <h2 className="text-base font-bold">Probation &amp; Confirmation Queue</h2>
            {data.probationReviews.map((pr) => (
              <div key={pr.id} className="rounded-2xl bg-[#F9F9FC] border border-[#E4E4EC] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold">
                    {pr.full_name} ({pr.employee_code})
                  </div>
                  <div className="text-[#6B6B7B] font-mono-num text-[11px]">
                    {pr.department_name} · Review Date {pr.scheduled_date}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill tone={statusToTone(pr.outcome)}>{pr.outcome}</StatusPill>
                  {pr.outcome === "PENDING" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void confirmProbation(pr.id, "CONFIRMED")}
                        className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => void confirmProbation(pr.id, "EXTENDED")}
                        className="rounded-full border border-[#E4E4EC] px-3 py-1 text-[11px] font-semibold"
                      >
                        Extend
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}
      </div>

      {/* Expenses & Helpdesk */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-4">
          <h2 className="text-base font-bold">Expense Claims</h2>
          <form onSubmit={submitExpense} className="grid grid-cols-2 gap-2.5 text-xs">
            <input
              required
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              placeholder="Category"
              className="rounded-xl border border-[#E4E4EC] px-3 py-2"
            />
            <input
              required
              type="number"
              min={1}
              value={expForm.amountInr}
              onChange={(e) => setExpForm({ ...expForm, amountInr: Number(e.target.value) })}
              placeholder="Amount INR"
              className="rounded-xl border border-[#E4E4EC] px-3 py-2"
            />
            <input
              required
              value={expForm.description}
              onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
              placeholder="Expense description..."
              className="col-span-2 rounded-xl border border-[#E4E4EC] px-3 py-2"
            />
            <button type="submit" className="col-span-2 rounded-full bg-[#0E0E12] text-white py-2 font-semibold">
              Submit Claim
            </button>
          </form>

          <div className="space-y-2">
            {data.expenses.map((ex) => (
              <div key={ex.id} className="rounded-xl bg-[#F9F9FC] border border-[#E4E4EC] px-3.5 py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">
                    {ex.category} · <span className="font-mono-num">{formatInr(ex.amount_inr)}</span>
                  </div>
                  <div className="text-[#6B6B7B] text-[11px]">
                    {ex.full_name} · {ex.description}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusPill tone={statusToTone(ex.status)}>{ex.status}</StatusPill>
                  {data.permissions.canExpenseApprove && ex.status === "PENDING" && (
                    <button
                      type="button"
                      onClick={() => void decideExpense(ex.id, "APPROVED")}
                      className="rounded-full bg-[#0E0E12] text-white px-2.5 py-1 text-[11px]"
                    >
                      Approve
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-4">
          <h2 className="text-base font-bold">HR &amp; IT Helpdesk</h2>
          <form onSubmit={submitTicket} className="space-y-2.5 text-xs">
            <input
              required
              value={tktForm.subject}
              onChange={(e) => setTktForm({ ...tktForm, subject: e.target.value })}
              placeholder="Ticket subject"
              className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2"
            />
            <textarea
              required
              rows={2}
              value={tktForm.description}
              onChange={(e) => setTktForm({ ...tktForm, description: e.target.value })}
              placeholder="Describe your HR, payroll, or IT issue..."
              className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2"
            />
            <button type="submit" className="w-full rounded-full bg-[#0E0E12] text-white py-2 font-semibold">
              Raise Support Ticket
            </button>
          </form>

          <div className="space-y-2">
            {data.tickets.map((t) => (
              <div key={t.id} className="rounded-xl bg-[#F9F9FC] border border-[#E4E4EC] px-3.5 py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">
                    <span className="font-mono-num">{t.ticket_code}</span> · {t.subject}
                  </div>
                  <div className="text-[#6B6B7B] text-[11px]">
                    {t.full_name} · {t.category}
                  </div>
                </div>
                <StatusPill tone={statusToTone(t.status)}>{t.status}</StatusPill>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

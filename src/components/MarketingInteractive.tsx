"use client";

import React from "react";
import Link from "next/link";
import { formatInr } from "./BrandPrimitives";

export interface PublicPlan {
  id: string;
  code: string;
  name: string;
  pricePerSeatInr: number;
  baseFeeInr: number;
  maxSeats: number;
  trialDays: number;
  features: string[];
}

export function PricingCalculator({ plans }: { plans: PublicPlan[] }) {
  const [seats, setSeats] = React.useState(15);
  const [annual, setAnnual] = React.useState(false);

  return (
    <div id="pricing" className="bg-white rounded-[24px] border border-[#E4E4EC] p-7 md:p-9">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <span className="inline-block rounded-full bg-[#E6E2FC] text-[#4A3FB0] px-3 py-1 text-xs font-medium mb-2">
            Transparent INR Pricing
          </span>
          <h2 className="text-2xl font-bold tracking-tight">Plans that scale with your team</h2>
          <p className="text-sm text-[#6B6B7B] mt-1">
            Driven live from the Platform Console. All prices exclude 18% GST.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="bg-[#F1F1F5] rounded-full p-1 flex items-center text-xs font-medium">
            <button
              type="button"
              onClick={() => setAnnual(false)}
              className={`px-3.5 py-1.5 rounded-full transition ${
                !annual ? "bg-[#0E0E12] text-white" : "text-[#6B6B7B]"
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setAnnual(true)}
              className={`px-3.5 py-1.5 rounded-full transition ${
                annual ? "bg-[#0E0E12] text-white" : "text-[#6B6B7B]"
              }`}
            >
              Annual (-15%)
            </button>
          </div>

          <div className="flex items-center gap-3 bg-[#F1F1F5] rounded-full px-4 py-2 text-xs whitespace-nowrap">
            <span className="text-[#6B6B7B] shrink-0">Team size:</span>
            <input
              type="range"
              min={5}
              max={200}
              value={seats}
              onChange={(e) => setSeats(Number(e.target.value))}
              className="accent-[#0E0E12]"
              aria-label="Team size seats"
            />
            <span className="font-mono-num font-semibold w-16 text-right shrink-0 whitespace-nowrap">{seats} seats</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {plans.map((p, idx) => {
          const rawMonthly = p.baseFeeInr + seats * p.pricePerSeatInr;
          const discounted = annual ? Math.round(rawMonthly * 0.85) : rawMonthly;
          const tileBg =
            idx === 1 ? "bg-[#BBB2F7]" : idx === 2 ? "bg-[#F9F9FC]" : "bg-[#FFFFFF]";
          return (
            <div
              key={p.id}
              className={`${tileBg} rounded-[20px] border border-[#E4E4EC] p-6 flex flex-col justify-between`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-lg font-bold">{p.name}</h3>
                  <span className="rounded-full bg-white/80 border border-[#E4E4EC] px-2.5 py-0.5 text-[11px] font-mono-num">
                    {p.trialDays}d trial
                  </span>
                </div>
                <div className="my-4">
                  <div className="text-3xl font-bold font-mono-num">{formatInr(discounted)}</div>
                  <div className="text-xs text-[#6B6B7B] font-mono-num mt-1">
                    {formatInr(p.baseFeeInr)} base + {formatInr(p.pricePerSeatInr)}/seat · up to {p.maxSeats} seats
                  </div>
                </div>
                <ul className="space-y-2 text-xs text-[#0E0E12] mt-4">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0E0E12] mt-1.5 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                href={`/signup?plan=${p.code}`}
                className="mt-6 block text-center rounded-full bg-[#0E0E12] text-white py-2.5 text-xs font-semibold hover:opacity-90 transition"
              >
                Start {p.trialDays}-Day Free Trial
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LeadCaptureForm() {
  const [form, setForm] = React.useState({
    name: "",
    email: "",
    company: "",
    companySize: "11-50",
    phone: "",
    message: "",
  });
  const [status, setStatus] = React.useState<"idle" | "submitting" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = React.useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("submitting");
    setErrorMsg("");
    try {
      const res = await fetch("/api/public/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, source: "marketing-demo" }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setStatus("error");
        setErrorMsg(data.error ?? "Failed to submit");
        return;
      }
      setStatus("done");
      setForm({ name: "", email: "", company: "", companySize: "11-50", phone: "", message: "" });
    } catch {
      setStatus("error");
      setErrorMsg("Network error");
    }
  }

  return (
    <form onSubmit={onSubmit} id="demo" className="bg-white rounded-[24px] border border-[#E4E4EC] p-7">
      <h3 className="text-xl font-bold mb-1">Book a live walkthrough</h3>
      <p className="text-xs text-[#6B6B7B] mb-5">
        Submissions land directly in the DeploriX Platform Console lead inbox.
      </p>

      {status === "done" && (
        <div className="mb-4 rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-3 text-xs font-medium">
          Demo request received! Our onboarding team will reach out shortly.
        </div>
      )}
      {status === "error" && (
        <div className="mb-4 rounded-2xl bg-[#FFE0E6] text-[#B3261E] px-4 py-3 text-xs font-medium">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input
          required
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="Your full name"
          className="rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#0E0E12]"
        />
        <input
          required
          type="email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          placeholder="Work email"
          className="rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#0E0E12]"
        />
        <input
          required
          value={form.company}
          onChange={(e) => setForm({ ...form, company: e.target.value })}
          placeholder="Company name"
          className="rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#0E0E12]"
        />
        <select
          value={form.companySize}
          onChange={(e) => setForm({ ...form, companySize: e.target.value })}
          className="rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs bg-white focus:outline-none focus:border-[#0E0E12]"
        >
          <option value="1-50">1–50 employees</option>
          <option value="51-200">51–200 employees</option>
          <option value="201-500">201–500 employees</option>
          <option value="500+">500+ employees</option>
        </select>
      </div>
      <textarea
        rows={3}
        value={form.message}
        onChange={(e) => setForm({ ...form, message: e.target.value })}
        placeholder="Tell us about your attendance, shift, or India payroll needs..."
        className="w-full mt-3 rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#0E0E12]"
      />
      <button
        type="submit"
        disabled={status === "submitting"}
        className="mt-4 rounded-full bg-[#0E0E12] text-white px-6 py-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
      >
        {status === "submitting" ? "Submitting..." : "Request Demo"}
      </button>
    </form>
  );
}

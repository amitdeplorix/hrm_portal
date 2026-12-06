"use client";

import React from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandPrimitives";

export default function SignupPage() {
  const [form, setForm] = React.useState({
    companyName: "",
    companySize: "1-50",
    adminName: "",
    adminEmail: "",
    adminPassword: "",
    planCode: "GROWTH" as "STARTER" | "GROWTH" | "ENTERPRISE",
    city: "Bengaluru",
    state: "Karnataka",
  });
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/public/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const rawText = await res.text();
      let data: { ok?: boolean; error?: string; redirectTo?: string } = {};
      try {
        data = JSON.parse(rawText) as { ok?: boolean; error?: string; redirectTo?: string };
      } catch {
        setError(`Server returned unexpected response (${res.status})`);
        setLoading(false);
        return;
      }
      if (!res.ok) {
        setError(data.error ?? "Signup failed");
        setLoading(false);
        return;
      }
      window.location.assign(data.redirectTo ?? "/app/settings?wizard=1");
    } catch {
      setError("Network error during signup");
      setLoading(false);
    }
  }

  return (
    <div className="dot-canvas min-h-screen flex items-center justify-center p-5">
      <div className="w-full max-w-lg bg-white rounded-[24px] border border-[#E4E4EC] p-7">
        <Link href="/" className="inline-flex items-center gap-2.5 mb-5">
          <BrandLogo size={28} />
          <span className="font-bold text-base">DeploriX Flow</span>
        </Link>

        <h1 className="text-2xl font-bold tracking-tight">Create your company workspace</h1>
        <p className="text-xs text-[#6B6B7B] mt-1">
          Instant isolated tenant provisioning with General Shift (11:00–20:00 IST), India
          holidays, and leave defaults.
        </p>

        {error && (
          <div className="mt-4 rounded-xl bg-[#FFE0E6] text-[#B3261E] px-3.5 py-2.5 text-xs font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Company Name</label>
              <input
                required
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                placeholder="e.g. Horizon Tech Pvt Ltd"
                className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Plan</label>
              <select
                value={form.planCode}
                onChange={(e) =>
                  setForm({ ...form, planCode: e.target.value as "STARTER" | "GROWTH" | "ENTERPRISE" })
                }
                className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs bg-white"
              >
                <option value="STARTER">Starter (14-day trial)</option>
                <option value="GROWTH">Growth (14-day trial)</option>
                <option value="ENTERPRISE">Enterprise (30-day trial)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Your Full Name</label>
              <input
                required
                value={form.adminName}
                onChange={(e) => setForm({ ...form, adminName: e.target.value })}
                placeholder="Super Admin Name"
                className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Work Email</label>
              <input
                required
                type="email"
                value={form.adminEmail}
                onChange={(e) => setForm({ ...form, adminEmail: e.target.value })}
                placeholder="founder@company.in"
                className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Password (min 8 characters)</label>
            <input
              required
              minLength={8}
              type="password"
              value={form.adminPassword}
              onChange={(e) => setForm({ ...form, adminPassword: e.target.value })}
              className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-[#0E0E12] text-white py-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {loading ? "Provisioning workspace..." : "Launch Free Trial Workspace"}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#E4E4EC] text-xs text-[#6B6B7B] flex justify-between">
          <span>Already have a workspace?</span>
          <Link href="/login" className="font-semibold text-[#0E0E12] underline">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}

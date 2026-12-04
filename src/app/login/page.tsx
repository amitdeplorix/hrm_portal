"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrandLogo, StatusPill } from "@/components/BrandPrimitives";

const DEMO_ACCOUNTS = [
  {
    label: "Kiran Shetty",
    role: "Employee · EMP-004",
    email: "kiran@deplorix.io",
    tone: "info" as const,
  },
  {
    label: "Priya Sharma",
    role: "HR Admin · DeploriX",
    email: "priya@deplorix.io",
    tone: "ok" as const,
  },
  {
    label: "Arjun Kapoor",
    role: "Payroll Admin · DeploriX",
    email: "arjun@deplorix.io",
    tone: "warn" as const,
  },
  {
    label: "Vikram Menon",
    role: "Super Admin · DeploriX",
    email: "vikram@deplorix.io",
    tone: "ok" as const,
  },
  {
    label: "Ritu Deshpande",
    role: "Tenant #2 · Acme FinTech",
    email: "admin@acmelabs.in",
    tone: "leave" as const,
  },
  {
    label: "Platform Owner",
    role: "SaaS Console · DeploriX",
    email: "owner@deplorix.io",
    tone: "error" as const,
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("kiran@deplorix.io");
  const [password, setPassword] = React.useState("DeploriX@2026");
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  async function doLogin(targetEmail: string, targetPassword: string) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; redirectTo?: string };
      if (!res.ok) {
        setError(data.error ?? "Login failed");
        setLoading(false);
        return;
      }
      router.push(data.redirectTo ?? "/app");
      router.refresh();
    } catch {
      setError("Network error while signing in");
      setLoading(false);
    }
  }

  return (
    <div className="dot-canvas min-h-screen flex items-center justify-center p-5">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        {/* Login Card */}
        <div className="bg-white rounded-[24px] border border-[#E4E4EC] p-7 flex flex-col justify-between">
          <div>
            <Link href="/" className="inline-flex items-center gap-2.5 mb-6">
              <BrandLogo size={28} />
              <span className="font-bold text-base">DeploriX Flow</span>
            </Link>
            <h1 className="text-2xl font-bold tracking-tight">Sign in to your workspace</h1>
            <p className="text-xs text-[#6B6B7B] mt-1">
              Scrypt password verification · HttpOnly server sessions
            </p>

            {error && (
              <div className="mt-4 rounded-xl bg-[#FFE0E6] text-[#B3261E] px-3.5 py-2.5 text-xs font-medium">
                {error}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void doLogin(email, password);
              }}
              className="mt-5 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-medium mb-1">Work Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#0E0E12]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Password</label>
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#0E0E12]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-full bg-[#0E0E12] text-white py-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {loading ? "Signing in..." : "Sign In"}
              </button>
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-[#E4E4EC] text-xs text-[#6B6B7B] flex items-center justify-between">
            <span>New company?</span>
            <Link href="/signup" className="font-semibold text-[#0E0E12] underline">
              Start 14-day free trial
            </Link>
          </div>
        </div>

        {/* Role Quick-Switch Panel */}
        <div className="bg-[#BBB2F7] rounded-[24px] p-7 flex flex-col justify-between">
          <div>
            <span className="inline-block bg-white rounded-full px-3 py-1 text-[11px] font-mono-num font-medium mb-3">
              SANDBOX DEMO ROLES
            </span>
            <h2 className="text-xl font-bold">One-click role sign-in</h2>
            <p className="text-xs mt-1 text-[#0E0E12]/80">
              Test RBAC, field-level masking, payroll locks, and cross-tenant isolation across
              seeded accounts (password: <code className="font-mono-num">DeploriX@2026</code>).
            </p>

            <div className="mt-4 space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword("DeploriX@2026");
                    void doLogin(acc.email, "DeploriX@2026");
                  }}
                  className="w-full bg-white hover:bg-[#F9F9FC] rounded-2xl px-4 py-2.5 flex items-center justify-between text-left transition border border-[#E4E4EC]"
                >
                  <div>
                    <div className="text-xs font-semibold">{acc.label}</div>
                    <div className="text-[11px] text-[#6B6B7B] font-mono-num">{acc.email}</div>
                  </div>
                  <StatusPill tone={acc.tone}>{acc.role}</StatusPill>
                </button>
              ))}
            </div>
          </div>

          <Link href="/" className="text-xs font-semibold underline mt-5 inline-block">
            ← Back to DeploriX Flow Website
          </Link>
        </div>
      </div>
    </div>
  );
}

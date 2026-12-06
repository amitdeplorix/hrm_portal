"use client";

import React from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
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
    label: "SaaS Console",
    role: "Platform Owner",
    email: "owner@deplorix.io",
    tone: "error" as const,
  },
];

export default function LoginPage() {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [ephemeralWarning, setEphemeralWarning] = React.useState(false);

  React.useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { ephemeralVercelSqlite?: boolean }) => {
        if (d.ephemeralVercelSqlite) setEphemeralWarning(true);
      })
      .catch(() => {});
  }, []);

  async function doLogin(targetEmail: string, targetPassword: string) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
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
        setError(data.error ?? "Login failed");
        setLoading(false);
        return;
      }
      // Full navigation avoids stale Next.js App Router redirect caches after cookie update
      window.location.assign(data.redirectTo ?? "/app");
    } catch {
      setError("Network error while signing in");
      setLoading(false);
    }
  }

  return (
    <div className="dot-canvas min-h-screen flex items-center justify-center p-5">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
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

            {ephemeralWarning && (
              <div className="mt-4 rounded-xl bg-[#FFF3CD] text-[#7A4F01] border border-[#F5D67B] px-3.5 py-2.5 text-xs font-medium">
                Vercel is currently missing Supabase environment variables (<code className="font-mono-num">DATABASE_URL</code>). Add your Supabase Pooler <code className="font-mono-num">DATABASE_URL</code> and keys in Vercel Settings → Environment Variables and redeploy so login sessions persist across serverless routes.
              </div>
            )}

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
                <label className="block text-xs font-medium mb-1">Work Email or Employee ID</label>
                <input
                  required
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="kiran@deplorix.io or EMP-004"
                  className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#0E0E12]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Password</label>
                <div className="relative">
                  <input
                    required
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-[#E4E4EC] px-3.5 py-2.5 pr-10 text-xs focus:outline-none focus:border-[#0E0E12]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B6B7B] hover:text-[#0E0E12]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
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

        <div className="bg-[#BBB2F7] rounded-[24px] p-7 flex flex-col justify-between">
          <div>
            <span className="inline-block bg-white rounded-full px-3 py-1 text-[11px] font-mono-num font-medium mb-3">
              3 CORE ROLES
            </span>
            <h2 className="text-xl font-bold">One-click sign-in</h2>
            <p className="text-xs mt-1 text-[#0E0E12]/80">
              Switch cleanly between Employee, HR Admin, and SaaS Console (password:{" "}
              <code className="font-mono-num">DeploriX@2026</code>).
            </p>

            <div className="mt-5 space-y-2.5">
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
                  className="w-full bg-white hover:bg-[#F9F9FC] rounded-2xl px-4 py-3 flex items-center justify-between text-left transition border border-[#E4E4EC]"
                >
                  <div>
                    <div className="text-sm font-semibold">{acc.label}</div>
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

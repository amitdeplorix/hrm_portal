"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrandLogo, formatInr, StatusPill, statusToTone } from "@/components/BrandPrimitives";

interface PlatformOverview {
  metrics: {
    totalCompanies: number;
    activeCompanies: number;
    trialCompanies: number;
    totalMrrInr: number;
    openLeads: number;
  };
  tenants: Array<{
    id: string;
    slug: string;
    name: string;
    status: string;
    seat_limit: number;
    plan_id?: string;
    plan_code: string;
    plan_name: string;
    active_employees: number;
    mrr_inr: number | null;
  }>;
  plans: Array<{
    id: string;
    code: string;
    name: string;
    price_per_seat_inr: number;
    base_fee_inr: number;
    max_seats: number;
  }>;
  leads: Array<{
    id: string;
    name: string;
    email: string;
    company: string;
    company_size: string;
    source: string;
    status: string;
    created_at: string;
  }>;
  impersonationSessions: Array<{
    id: string;
    tenant_name: string;
    reason: string;
    status: string;
    expires_at: string;
  }>;
}

export default function PlatformConsolePage() {
  const router = useRouter();
  const [data, setData] = React.useState<PlatformOverview | null>(null);
  const [err, setErr] = React.useState("");
  const [msg, setMsg] = React.useState("");

  async function load() {
    const res = await fetch("/api/platform/overview", { cache: "no-store" });
    if (res.status === 401 || res.status === 403) {
      router.push("/login");
      return;
    }
    if (res.ok) {
      setData((await res.json()) as PlatformOverview);
    }
  }

  React.useEffect(() => {
    void load();
  }, []);

  async function callManage(body: Record<string, unknown>) {
    setErr("");
    setMsg("");
    const res = await fetch("/api/platform/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as { error?: string; redirectTo?: string };
    if (!res.ok) {
      setErr(json.error ?? "Action failed");
      return;
    }
    if (json.redirectTo) {
      router.push(json.redirectTo);
      router.refresh();
      return;
    }
    setMsg("Platform update saved.");
    await load();
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  if (!data) {
    return <div className="dot-canvas min-h-screen flex items-center justify-center text-xs">Loading Platform Console...</div>;
  }

  return (
    <div className="dot-canvas min-h-screen text-[#0E0E12] p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="bg-white rounded-[20px] border border-[#E4E4EC] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo size={28} />
            <div>
              <div className="font-bold text-base">DeploriX Platform Owner Console</div>
              <div className="text-[11px] text-[#6B6B7B]">
                Zero-PII isolation · Manage tenants, plans, billing, leads &amp; approved support
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Link href="/" className="rounded-full border border-[#E4E4EC] px-4 py-1.5 text-xs font-semibold">
              Public Site
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold"
            >
              Sign Out
            </button>
          </div>
        </header>

        {msg && <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium">{msg}</div>}
        {err && <div className="rounded-2xl bg-[#FFE0E6] text-[#B3261E] px-4 py-2.5 text-xs font-medium">{err}</div>}

        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="bg-[#BBB2F7] rounded-[18px] p-5">
            <div className="text-xs font-medium">Companies</div>
            <div className="text-2xl font-bold font-mono-num mt-1">{data.metrics.totalCompanies}</div>
            <div className="text-[11px] mt-1">
              {data.metrics.activeCompanies} Active · {data.metrics.trialCompanies} Trial
            </div>
          </div>
          <div className="bg-[#FFA95C] rounded-[18px] p-5">
            <div className="text-xs font-medium">Monthly Recurring Revenue</div>
            <div className="text-2xl font-bold font-mono-num mt-1">{formatInr(data.metrics.totalMrrInr)}</div>
            <div className="text-[11px] mt-1">INR (Excl. GST)</div>
          </div>
          <div className="bg-[#FF7FC6] rounded-[18px] p-5">
            <div className="text-xs font-medium">Open Marketing Leads</div>
            <div className="text-2xl font-bold font-mono-num mt-1">{data.metrics.openLeads}</div>
            <div className="text-[11px] mt-1">From public site forms</div>
          </div>
          <div className="bg-white rounded-[18px] border border-[#E4E4EC] p-5">
            <div className="text-xs font-medium">Plans Live</div>
            <div className="text-2xl font-bold font-mono-num mt-1">{data.plans.length}</div>
            <div className="text-[11px] text-[#6B6B7B] mt-1">Console-driven pricing</div>
          </div>
        </div>

        {/* Companies Table */}
        <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5">
          <h2 className="text-base font-bold mb-3">Tenant Workspaces</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#6B6B7B] border-b border-[#E4E4EC]">
                  <th className="py-2 text-left">Company</th>
                  <th className="py-2 text-left">Plan</th>
                  <th className="py-2 text-left">Seats</th>
                  <th className="py-2 text-left">Status</th>
                  <th className="py-2 text-right">Controls</th>
                </tr>
              </thead>
              <tbody>
                {data.tenants.map((t) => (
                  <tr key={t.id} className="border-b border-[#E4E4EC]/60 last:border-none">
                    <td className="py-3">
                      <div className="font-semibold">{t.name}</div>
                      <div className="font-mono-num text-[11px] text-[#6B6B7B]">{t.slug}</div>
                    </td>
                    <td className="py-3">{t.plan_name}</td>
                    <td className="py-3 font-mono-num">
                      {t.active_employees} / {t.seat_limit}
                    </td>
                    <td className="py-3">
                      <StatusPill tone={statusToTone(t.status)}>{t.status}</StatusPill>
                    </td>
                    <td className="py-3 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void callManage({
                            action: "UPDATE_TENANT",
                            tenantId: t.id,
                            seatLimit: t.seat_limit + 10,
                          })
                        }
                        className="rounded-full border border-[#E4E4EC] px-3 py-1 text-[11px] font-semibold"
                      >
                        +10 Seats
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void callManage({
                            action: "UPDATE_TENANT",
                            tenantId: t.id,
                            status: t.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED",
                          })
                        }
                        className="rounded-full border border-[#E4E4EC] px-3 py-1 text-[11px] font-semibold"
                      >
                        {t.status === "SUSPENDED" ? "Reactivate" : "Suspend"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void callManage({
                            action: "REQUEST_IMPERSONATION",
                            tenantId: t.id,
                            reason: "Onboarding assistance requested via support ticket",
                          })
                        }
                        className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                      >
                        Request Support Access
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Impersonation Sessions & Leads */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-3">
            <h2 className="text-base font-bold">Customer-Approved Support Sessions</h2>
            {data.impersonationSessions.length === 0 ? (
              <p className="text-xs text-[#6B6B7B]">No support impersonation requests yet.</p>
            ) : (
              data.impersonationSessions.map((imp) => (
                <div key={imp.id} className="rounded-xl bg-[#F9F9FC] border border-[#E4E4EC] p-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold">{imp.tenant_name}</div>
                    <div className="text-[#6B6B7B]">{imp.reason}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill tone={statusToTone(imp.status)}>{imp.status}</StatusPill>
                    {imp.status === "APPROVED" && (
                      <button
                        type="button"
                        onClick={() =>
                          void callManage({ action: "ENTER_IMPERSONATION", impersonationId: imp.id })
                        }
                        className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                      >
                        Enter Session
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-3">
            <h2 className="text-base font-bold">Marketing Leads Inbox</h2>
            {data.leads.map((l) => (
              <div key={l.id} className="rounded-xl bg-[#F9F9FC] border border-[#E4E4EC] p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">
                    {l.name} · {l.company} ({l.company_size})
                  </div>
                  <div className="text-[#6B6B7B] font-mono-num text-[11px]">
                    {l.email} · via {l.source}
                  </div>
                </div>
                <select
                  value={l.status}
                  onChange={(e) =>
                    void callManage({ action: "UPDATE_LEAD", leadId: l.id, status: e.target.value })
                  }
                  className="rounded-full border border-[#E4E4EC] px-3 py-1 text-[11px] bg-white font-semibold"
                >
                  <option value="NEW">NEW</option>
                  <option value="CONTACTED">CONTACTED</option>
                  <option value="DEMO_BOOKED">DEMO_BOOKED</option>
                  <option value="TRIAL">TRIAL</option>
                  <option value="WON">WON</option>
                  <option value="LOST">LOST</option>
                </select>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

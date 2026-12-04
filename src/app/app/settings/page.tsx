"use client";

import React from "react";
import { StatusPill, statusToTone } from "@/components/BrandPrimitives";

interface SettingsPayload {
  canEditSettings: boolean;
  tenant: {
    id: string;
    name: string;
    legal_name: string;
    city: string;
    plan_name: string;
    status: string;
    seat_limit: number;
    setup_step: number;
    setup_completed: number;
  };
  impersonationRequests: Array<{
    id: string;
    platform_email: string;
    reason: string;
    status: string;
    expires_at: string;
  }>;
}

interface ComplianceExtra {
  permissions: { canAudit: boolean; canDpdp: boolean };
  dataRequests: Array<{
    id: string;
    full_name: string;
    employee_code: string;
    request_type: string;
    status: string;
    resolution_note: string;
  }>;
  auditLogs: Array<{
    id: string;
    actor_email: string | null;
    actor_role: string;
    action: string;
    entity_type: string;
    entity_id: string;
    created_at: string;
  }>;
}

export default function SettingsAndDpdpPage() {
  const [settings, setSettings] = React.useState<SettingsPayload | null>(null);
  const [extra, setExtra] = React.useState<ComplianceExtra | null>(null);
  const [exportBundle, setExportBundle] = React.useState<string>("");
  const [msg, setMsg] = React.useState("");

  async function load() {
    const [sRes, cRes] = await Promise.all([
      fetch("/api/app/settings", { cache: "no-store" }),
      fetch("/api/app/compliance", { cache: "no-store" }),
    ]);
    if (sRes.ok) setSettings((await sRes.json()) as SettingsPayload);
    if (cRes.ok) setExtra((await cRes.json()) as ComplianceExtra);
  }

  React.useEffect(() => {
    void load();
  }, []);

  async function advanceWizard() {
    if (!settings) return;
    const nextStep = Math.min(12, settings.tenant.setup_step + 1);
    const res = await fetch("/api/app/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "UPDATE_COMPANY",
        setupStep: nextStep,
        setupCompleted: nextStep >= 12,
      }),
    });
    if (res.ok) {
      setMsg(`Setup wizard saved at step ${nextStep} of 12.`);
      await load();
    }
  }

  async function decideImp(impersonationId: string, decision: "APPROVED" | "REVOKED") {
    const res = await fetch("/api/app/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "DECIDE_IMPERSONATION", impersonationId, decision }),
    });
    if (res.ok) {
      setMsg(`Support access ${decision.toLowerCase()}.`);
      await load();
    }
  }

  async function requestDsr(requestType: "EXPORT" | "ERASURE") {
    if (
      requestType === "ERASURE" &&
      !window.confirm(
        "DPDP Erasure will anonymize your employee record and deactivate login access once fulfilled by HR. Continue?"
      )
    ) {
      return;
    }
    const res = await fetch("/api/app/dpdp/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestType }),
    });
    if (res.ok) {
      setMsg(`DPDP ${requestType} request submitted.`);
      await load();
    }
  }

  async function fulfillDsr(id: string, requestType?: string) {
    if (
      requestType === "ERASURE" &&
      !window.confirm(
        "Fulfilling this DPDP Erasure request permanently anonymizes the employee PII and deactivates their login. Proceed?"
      )
    ) {
      return;
    }
    const res = await fetch(`/api/app/dpdp/requests/${id}`, { method: "POST" });
    if (res.ok) {
      const json = (await res.json()) as { type: string; exportBundle?: unknown };
      if (json.exportBundle) {
        setExportBundle(JSON.stringify(json.exportBundle, null, 2));
      }
      setMsg(`DPDP ${json.type} fulfilled and logged.`);
      await load();
    } else {
      const errJson = (await res.json()) as { error?: string };
      setMsg(errJson.error ?? "Could not fulfill DPDP request.");
    }
  }

  async function revokeAllSessions() {
    await fetch("/api/auth/revoke-all", { method: "POST" });
    window.location.href = "/login";
  }

  if (!settings || !extra) {
    return <div className="py-12 text-center text-xs text-[#6B6B7B]">Loading settings &amp; privacy center...</div>;
  }

  return (
    <div className="pt-3 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Settings, DPDP Privacy &amp; Audit Trail</h1>
          <p className="text-xs text-[#6B6B7B] mt-0.5">
            Workspace configuration, customer-approved support access, and DPDP Act 2023 controls.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void revokeAllSessions()}
          className="rounded-full bg-[#FFE0E6] text-[#B3261E] px-4 py-2 text-xs font-semibold"
        >
          Revoke All My Sessions
        </button>
      </div>

      {msg && <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium">{msg}</div>}

      {/* Company & Setup Wizard */}
      <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold">{settings.tenant.name}</h2>
            <StatusPill tone="info">{settings.tenant.plan_name}</StatusPill>
            <StatusPill tone={statusToTone(settings.tenant.status)}>{settings.tenant.status}</StatusPill>
          </div>
          <p className="text-xs text-[#6B6B7B] mt-1 font-mono-num">
            {settings.tenant.legal_name} · {settings.tenant.city} · Seat Limit {settings.tenant.seat_limit} · Setup Step{" "}
            {settings.tenant.setup_step}/12
          </p>
        </div>
        {settings.canEditSettings && settings.tenant.setup_completed === 0 && (
          <button
            type="button"
            onClick={() => void advanceWizard()}
            className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold"
          >
            Save &amp; Continue Setup Wizard
          </button>
        )}
      </section>

      {/* Customer-Approved Support Impersonation */}
      {settings.canEditSettings && settings.impersonationRequests.length > 0 && (
        <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-3">
          <h2 className="text-base font-bold">Platform Support Access Requests</h2>
          <p className="text-xs text-[#6B6B7B]">
            DeploriX platform engineers cannot view your employee data without your explicit time-limited approval.
          </p>
          {settings.impersonationRequests.map((imp) => (
            <div key={imp.id} className="rounded-2xl bg-[#F9F9FC] border border-[#E4E4EC] p-4 flex items-center justify-between text-xs">
              <div>
                <div className="font-semibold">{imp.platform_email}</div>
                <div className="text-[#6B6B7B]">Reason: {imp.reason}</div>
              </div>
              <div className="flex items-center gap-2">
                <StatusPill tone={statusToTone(imp.status)}>{imp.status}</StatusPill>
                {imp.status === "PENDING" && (
                  <button
                    type="button"
                    onClick={() => void decideImp(imp.id, "APPROVED")}
                    className="rounded-full bg-[#0E0E12] text-white px-3.5 py-1.5 text-[11px] font-semibold"
                  >
                    Approve 1h Access
                  </button>
                )}
                {imp.status === "APPROVED" && (
                  <button
                    type="button"
                    onClick={() => void decideImp(imp.id, "REVOKED")}
                    className="rounded-full bg-[#FFE0E6] text-[#B3261E] px-3.5 py-1.5 text-[11px] font-semibold"
                  >
                    Revoke
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* DPDP Act 2023 Data Subject Requests */}
      <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">DPDP Act 2023 Data Rights (Export &amp; Erasure)</h2>
            <p className="text-xs text-[#6B6B7B]">
              Request a copy of your personal HR records or trigger PII anonymization.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void requestDsr("EXPORT")}
              className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold"
            >
              Request Personal Data Export
            </button>
            <button
              type="button"
              onClick={() => void requestDsr("ERASURE")}
              className="rounded-full border border-[#E4E4EC] px-4 py-1.5 text-xs font-semibold"
            >
              Request Erasure
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {extra.dataRequests.map((dr) => (
            <div key={dr.id} className="rounded-xl bg-[#F9F9FC] border border-[#E4E4EC] px-4 py-2.5 flex items-center justify-between text-xs">
              <div>
                <span className="font-semibold">
                  {dr.full_name} ({dr.employee_code})
                </span>{" "}
                · <span className="font-mono-num">{dr.request_type}</span>
              </div>
              <div className="flex items-center gap-2">
                <StatusPill tone={statusToTone(dr.status)}>{dr.status}</StatusPill>
                {extra.permissions.canDpdp && dr.status === "OPEN" && (
                  <button
                    type="button"
                    onClick={() => void fulfillDsr(dr.id, dr.request_type)}
                    className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                  >
                    Fulfill Now
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {exportBundle && (
          <pre className="bg-[#0E0E12] text-[#E6E2FC] rounded-2xl p-4 text-[11px] font-mono-num overflow-x-auto max-h-64">
            {exportBundle}
          </pre>
        )}
      </section>

      {/* Immutable Audit Trail */}
      {extra.permissions.canAudit && (
        <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5">
          <h2 className="text-base font-bold mb-3">Immutable Audit Trail (Latest 40 Events)</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[#6B6B7B] border-b border-[#E4E4EC]">
                  <th className="py-2 text-left font-medium">Timestamp</th>
                  <th className="py-2 text-left font-medium">Actor</th>
                  <th className="py-2 text-left font-medium">Action</th>
                  <th className="py-2 text-left font-medium">Entity</th>
                </tr>
              </thead>
              <tbody>
                {extra.auditLogs.map((al) => (
                  <tr key={al.id} className="border-b border-[#E4E4EC]/60 last:border-none">
                    <td className="py-2 font-mono-num text-[11px] text-[#6B6B7B]">{al.created_at.slice(0, 19)}Z</td>
                    <td className="py-2">{al.actor_email ?? al.actor_role}</td>
                    <td className="py-2 font-mono-num font-medium">{al.action}</td>
                    <td className="py-2 font-mono-num text-[#6B6B7B]">
                      {al.entity_type}:{al.entity_id.slice(0, 14)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

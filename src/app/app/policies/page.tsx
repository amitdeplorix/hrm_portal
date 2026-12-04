"use client";

import React from "react";
import { ShieldCheck, FileLock2, CheckCircle2 } from "lucide-react";
import { StatusPill, statusToTone } from "@/components/BrandPrimitives";

interface CompliancePayload {
  permissions: {
    canDocAdmin: boolean;
    canPolicyWrite: boolean;
  };
  policies: Array<{
    id: string;
    title: string;
    version: string;
    summary: string;
    isMandatory: boolean;
    dueDate: string;
    ackCount: number;
    totalEmployees: number;
    selfAcknowledged: boolean;
  }>;
  documents: Array<{
    id: string;
    employeeName: string;
    employeeCode: string;
    category: string;
    title: string;
    fileName: string;
    verificationStatus: string;
    downloadUrl: string;
  }>;
}

export default function VaultAndPoliciesPage() {
  const [data, setData] = React.useState<CompliancePayload | null>(null);
  const [msg, setMsg] = React.useState("");
  const [err, setErr] = React.useState("");
  const [docTitle, setDocTitle] = React.useState("");
  const [docCategory, setDocCategory] = React.useState<"KYC" | "PAN" | "BANK" | "OTHER">("KYC");
  const [docContent, setDocContent] = React.useState("");

  async function load() {
    const res = await fetch("/api/app/compliance", { cache: "no-store" });
    if (res.ok) {
      setData((await res.json()) as CompliancePayload);
    }
  }

  React.useEffect(() => {
    void load();
  }, []);

  async function ackPolicy(id: string) {
    setMsg("");
    const res = await fetch(`/api/app/policies/${id}/acknowledge`, { method: "POST" });
    if (res.ok) {
      setMsg("Policy acknowledged.");
      await load();
    }
  }

  async function verifyDoc(id: string, status: "VERIFIED" | "REJECTED") {
    const res = await fetch(`/api/app/documents/${id}/verify`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setMsg(`Document marked ${status}.`);
      await load();
    }
  }

  async function uploadDoc(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    const base64 = btoa(unescape(encodeURIComponent(docContent || `Uploaded ${docTitle}`)));
    const res = await fetch("/api/app/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: docCategory,
        title: docTitle,
        fileName: `${docCategory.toLowerCase()}-proof.txt`,
        mimeType: "text/plain",
        contentBase64: base64,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) setErr(json.error ?? "Upload failed");
    else {
      setDocTitle("");
      setDocContent("");
      setMsg("Document stored securely in private vault.");
      await load();
    }
  }

  if (!data) {
    return <div className="py-12 text-center text-xs text-[#6B6B7B]">Loading private vault &amp; policies...</div>;
  }

  return (
    <div className="pt-3 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Private Document Vault &amp; Policies</h1>
        <p className="text-xs text-[#6B6B7B] mt-0.5">
          Documents are stored off-root and served via 120-second HMAC-SHA256 signed links.
        </p>
      </div>

      {msg && <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium">{msg}</div>}
      {err && <div className="rounded-2xl bg-[#FFE0E6] text-[#B3261E] px-4 py-2.5 text-xs font-medium">{err}</div>}

      {/* Policies */}
      <section className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4" />
          <h2 className="text-base font-bold">Company Policies &amp; Acknowledgements</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {data.policies.map((p) => (
            <div key={p.id} className="rounded-2xl bg-[#F9F9FC] border border-[#E4E4EC] p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <StatusPill tone={p.isMandatory ? "info" : "neutral"}>
                    {p.isMandatory ? "Mandatory" : "Optional"} · {p.version}
                  </StatusPill>
                  <span className="font-mono-num text-xs text-[#6B6B7B]">
                    {p.ackCount} / {p.totalEmployees} Acked
                  </span>
                </div>
                <div className="text-sm font-bold">{p.title}</div>
                <p className="text-xs text-[#6B6B7B] mt-1">{p.summary}</p>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-[11px] font-mono-num text-[#6B6B7B]">Due {p.dueDate}</span>
                {p.selfAcknowledged ? (
                  <StatusPill tone="ok">
                    <CheckCircle2 className="w-3 h-3 mr-1" /> Acknowledged
                  </StatusPill>
                ) : (
                  <button
                    type="button"
                    onClick={() => void ackPolicy(p.id)}
                    className="rounded-full bg-[#0E0E12] text-white px-4 py-1.5 text-xs font-semibold"
                  >
                    Acknowledge Policy
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Private Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-6 items-start">
        <form onSubmit={uploadDoc} className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FileLock2 className="w-4 h-4" />
            <h2 className="text-base font-bold">Upload to Private Vault</h2>
          </div>
          <select
            value={docCategory}
            onChange={(e) => setDocCategory(e.target.value as "KYC" | "PAN" | "BANK" | "OTHER")}
            className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs bg-white"
          >
            <option value="KYC">KYC Proof</option>
            <option value="PAN">PAN Card</option>
            <option value="BANK">Bank Cancelled Cheque</option>
            <option value="OTHER">Other Document</option>
          </select>
          <input
            required
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            placeholder="Document title (e.g. PAN Card Copy)"
            className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
          />
          <textarea
            rows={3}
            value={docContent}
            onChange={(e) => setDocContent(e.target.value)}
            placeholder="Reference details / text payload..."
            className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
          />
          <button type="submit" className="w-full rounded-full bg-[#0E0E12] text-white py-2.5 text-xs font-semibold">
            Upload Securely
          </button>
        </form>

        <div className="bg-white rounded-[20px] border border-[#E4E4EC] p-5">
          <h2 className="text-base font-bold mb-3">Vault Records (Short-Lived Signed URLs)</h2>
          <div className="space-y-2.5">
            {data.documents.map((d) => (
              <div
                key={d.id}
                className="rounded-2xl bg-[#F9F9FC] border border-[#E4E4EC] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="font-semibold">{d.title}</div>
                  <div className="text-[#6B6B7B] font-mono-num text-[11px]">
                    {d.employeeName} ({d.employeeCode}) · {d.category}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill tone={statusToTone(d.verificationStatus)}>{d.verificationStatus}</StatusPill>
                  <a
                    href={d.downloadUrl}
                    className="rounded-full bg-white border border-[#E4E4EC] px-3 py-1 text-[11px] font-semibold hover:bg-[#E6E2FC]"
                  >
                    Download
                  </a>
                  {data.permissions.canDocAdmin && d.verificationStatus === "PENDING" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void verifyDoc(d.id, "VERIFIED")}
                        className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                      >
                        Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => void verifyDoc(d.id, "REJECTED")}
                        className="rounded-full border border-[#E4E4EC] px-3 py-1 text-[11px] font-semibold"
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
      </div>
    </div>
  );
}

"use client";

import React from "react";

export function BrandLogo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true" className="shrink-0">
      <circle cx="13" cy="13" r="13" fill="#0E0E12" />
      <path d="M13 13V0a13 13 0 0 1 13 13z" fill="#FF7FC6" />
      <path d="M13 13H0a13 13 0 0 0 13 13z" fill="#BBB2F7" />
    </svg>
  );
}

const AVATAR_TONES = [
  "bg-[#E6E2FC] text-[#4A3FB0]",
  "bg-[#FFE6D0] text-[#B4501A]",
  "bg-[#FFD8EE] text-[#9C2367]",
  "bg-[#D3F6E0] text-[#1E7A47]",
];

export function EmployeeAvatar({
  name,
  avatarUrl,
  size = "md",
}: {
  name: string;
  avatarUrl?: string;
  size?: "sm" | "md" | "lg";
}) {
  const [imgFailed, setImgFailed] = React.useState(false);
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const toneIdx = name.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % AVATAR_TONES.length;
  const sizeCls =
    size === "sm"
      ? "h-8 w-8 text-xs"
      : size === "lg"
        ? "h-12 w-12 text-sm"
        : "h-9 w-9 text-xs";

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeCls} rounded-full object-cover border border-[#E4E4EC] shrink-0`}
      />
    );
  }

  return (
    <span
      className={`${sizeCls} ${AVATAR_TONES[toneIdx]} rounded-full inline-flex items-center justify-center font-semibold shrink-0`}
      aria-label={name}
    >
      {initials || "DX"}
    </span>
  );
}

export type PillTone = "ok" | "warn" | "info" | "leave" | "error" | "neutral";

const PILL_STYLES: Record<PillTone, string> = {
  ok: "bg-[#D3F6E0] text-[#1E7A47]",
  warn: "bg-[#FFE6D0] text-[#B4501A]",
  info: "bg-[#E6E2FC] text-[#4A3FB0]",
  leave: "bg-[#E0F2FE] text-[#0369A1]",
  error: "bg-[#FFE0E6] text-[#B3261E]",
  neutral: "bg-[#F1F1F5] text-[#6B6B7B]",
};

export function StatusPill({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: PillTone;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-0.5 text-xs font-medium whitespace-nowrap ${PILL_STYLES[tone]}`}
    >
      {children}
    </span>
  );
}

export function statusToTone(status: string): PillTone {
  const s = status.toUpperCase();
  if (["ACTIVE", "WORKING", "COMPLETED", "PAID", "APPROVED", "CONFIRMED", "VERIFIED", "ASSIGNED"].includes(s)) {
    return "ok";
  }
  if (["PROBATION", "ON_BREAK", "ON BREAK", "PENDING", "PENDING_ESIGN", "REVIEW", "TRIAL", "TRIALING"].includes(s)) {
    return "warn";
  }
  if (["ON_LEAVE", "ON LEAVE"].includes(s)) {
    return "leave";
  }
  if (["REJECTED", "FAILED", "SUSPENDED", "EXITED"].includes(s)) {
    return "error";
  }
  if (["MANDATORY", "HOLIDAY", "IMMUTABLE", "LOCKED", "E-SIGN"].includes(s)) {
    return "info";
  }
  return "neutral";
}

export function HeroDeskIllustration() {
  return (
    <svg width="136" height="96" viewBox="0 0 136 96" fill="none" aria-hidden="true" className="shrink-0 hidden sm:block">
      <circle cx="92" cy="48" r="38" fill="#E6E2FC" fillOpacity="0.65" />
      <circle cx="104" cy="24" r="11" fill="#FFFFFF" stroke="#0E0E12" strokeWidth="1.5" />
      <path d="M104 18v6l4 2" stroke="#0E0E12" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="40" y="64" width="76" height="4" rx="2" fill="#0E0E12" />
      <path d="M52 68v18M104 68v18" stroke="#0E0E12" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="58" y="42" width="32" height="22" rx="3" fill="#FFFFFF" stroke="#0E0E12" strokeWidth="1.6" />
      <circle cx="44" cy="36" r="7" fill="#FF7FC6" stroke="#0E0E12" strokeWidth="1.5" />
      <path d="M34 64c0-10 6-16 14-16 6 0 10 4 12 10l-8 6H34z" fill="#0E0E12" />
    </svg>
  );
}

export function PolicyCardIllustration() {
  return (
    <svg width="100%" height="96" viewBox="0 0 220 96" fill="none" aria-hidden="true">
      <rect width="220" height="96" rx="14" fill="#F6F5FB" />
      <circle cx="110" cy="48" r="30" fill="#FF7FC6" fillOpacity="0.85" />
      <rect x="78" y="28" width="64" height="44" rx="6" fill="#FFFFFF" stroke="#0E0E12" strokeWidth="1.6" />
      <path d="M90 40h40M90 49h32M90 58h24" stroke="#0E0E12" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="140" cy="64" r="9" fill="#D3F6E0" stroke="#0E0E12" strokeWidth="1.5" />
      <path d="M136 64l3 3 5-5" stroke="#0E0E12" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function PayslipCardIllustration() {
  return (
    <svg width="100%" height="96" viewBox="0 0 220 96" fill="none" aria-hidden="true">
      <rect width="220" height="96" rx="14" fill="#F6F5FB" />
      <circle cx="132" cy="48" r="24" fill="#E6E2FC" />
      <circle cx="96" cy="52" r="18" fill="#BBB2F7" fillOpacity="0.55" />
      <rect x="84" y="24" width="52" height="50" rx="8" fill="#FFFFFF" stroke="#0E0E12" strokeWidth="1.6" />
      <text x="110" y="54" textAnchor="middle" fill="#0E0E12" fontSize="18" fontWeight="700">₹</text>
    </svg>
  );
}

export function WeekCalendarWidget({
  monthLabel = "December 2026",
  activeDay = 4,
}: {
  monthLabel?: string;
  activeDay?: number;
}) {
  const days = [
    { dow: "Mo", num: 30 },
    { dow: "Tu", num: 1 },
    { dow: "We", num: 2 },
    { dow: "Th", num: 3 },
    { dow: "Fr", num: 4 },
    { dow: "Sa", num: 5 },
    { dow: "Su", num: 6 },
  ];

  return (
    <div className="bg-white rounded-[18px] border border-[#E4E4EC] p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs text-[#6B6B7B]">‹</span>
        <span className="text-sm font-semibold">{monthLabel}</span>
        <span className="text-xs text-[#6B6B7B]">›</span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {days.map((d) => {
          const isActive = d.num === activeDay;
          return (
            <div
              key={`${d.dow}-${d.num}`}
              className={`rounded-xl py-2 flex flex-col items-center justify-center ${
                isActive ? "bg-[#BBB2F7] text-[#0E0E12] font-semibold" : "text-[#0E0E12]"
              }`}
            >
              <span className="text-[11px] text-[#6B6B7B]">{d.dow}</span>
              <span className="text-xs font-mono-num mt-0.5">{String(d.num).padStart(2, "0")}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

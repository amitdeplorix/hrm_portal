import Link from "next/link";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { BrandLogo, HeroDeskIllustration, StatusPill } from "@/components/BrandPrimitives";
import { LeadCaptureForm, PricingCalculator, type PublicPlan } from "@/components/MarketingInteractive";

export const dynamic = "force-dynamic";

export default function MarketingHomePage() {
  ensureSeeded();
  const db = getDb();
  const rawPlans = db
    .prepare(
      `SELECT id, code, name, price_per_seat_inr, base_fee_inr, max_seats, trial_days, features_json
       FROM subscription_plans WHERE is_active = 1 ORDER BY price_per_seat_inr ASC`
    )
    .all() as Array<{
    id: string;
    code: string;
    name: string;
    price_per_seat_inr: number;
    base_fee_inr: number;
    max_seats: number;
    trial_days: number;
    features_json: string;
  }>;

  const plans: PublicPlan[] = rawPlans.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    pricePerSeatInr: p.price_per_seat_inr,
    baseFeeInr: p.base_fee_inr,
    maxSeats: p.max_seats,
    trialDays: p.trial_days,
    features: JSON.parse(p.features_json) as string[],
  }));

  return (
    <div className="dot-canvas min-h-screen text-[#0E0E12]">
      {/* Top Navbar */}
      <header className="max-w-6xl mx-auto px-5 py-5 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <BrandLogo size={30} />
          <span className="font-bold text-base tracking-tight">DeploriX Flow</span>
        </Link>
        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-[#6B6B7B]">
          <a href="#features" className="hover:text-[#0E0E12]">Modules</a>
          <a href="#pricing" className="hover:text-[#0E0E12]">Pricing</a>
          <a href="#security" className="hover:text-[#0E0E12]">Security &amp; DPDP</a>
          <a href="#demo" className="hover:text-[#0E0E12]">Book Demo</a>
        </nav>
        <div className="flex items-center gap-2.5">
          <Link
            href="/login"
            className="rounded-full bg-white border border-[#E4E4EC] px-4 py-2 text-xs font-semibold hover:bg-[#E6E2FC] transition"
          >
            Sign In
          </Link>
          <Link
            href="/signup"
            className="rounded-full bg-[#0E0E12] text-white px-4 py-2 text-xs font-semibold hover:opacity-90 transition"
          >
            Start Free Trial
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 pb-20 space-y-8">
        {/* Lavender Hero */}
        <section className="bg-[#BBB2F7] rounded-[24px] p-8 md:p-11 flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="max-w-xl">
            <span className="inline-block bg-white rounded-full px-3 py-1 text-[11px] font-mono-num font-medium mb-4">
              INDIA HRMS SAAS · IST · INR · DPDP 2023 READY
            </span>
            <h1 className="text-3xl md:text-5xl font-bold tracking-tight leading-[1.12]">
              Calm, auditable HR from check-in to locked payroll.
            </h1>
            <p className="text-sm md:text-base mt-4 text-[#0E0E12]/85 leading-relaxed">
              One multi-tenant platform for employee directory, immutable attendance timers, leave
              workflows, India statutory payroll (PF, ESI, PT, TDS), private document vault, and
              company policy compliance.
            </p>
            <div className="flex flex-wrap items-center gap-3 mt-6">
              <Link
                href="/signup"
                className="rounded-full bg-[#0E0E12] text-white px-6 py-3 text-xs font-semibold hover:opacity-90 transition"
              >
                Start 14-Day Free Trial
              </Link>
              <Link
                href="/login"
                className="rounded-full bg-white text-[#0E0E12] px-6 py-3 text-xs font-semibold hover:bg-[#E6E2FC] transition"
              >
                Explore Live Demo Workspace
              </Link>
            </div>
          </div>

          {/* Mini Workspace Preview Card */}
          <div className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 w-full md:w-[340px] shrink-0 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="rounded-full bg-[#E6E2FC] text-[#4A3FB0] px-2.5 py-0.5 text-[11px] font-mono-num font-medium">
                WORKING · IST
              </span>
              <span className="font-mono-num text-sm font-semibold">04:23:07</span>
            </div>
            <div className="text-sm font-bold">General Shift · Kiran Shetty</div>
            <div className="text-[11px] text-[#6B6B7B] mt-0.5">
              11:00 AM – 08:00 PM · Multiple breaks tracked
            </div>
            <div className="grid grid-cols-3 gap-2 mt-4">
              <div className="rounded-xl bg-[#BBB2F7] p-2.5">
                <div className="text-[10px] font-medium">Casual</div>
                <div className="font-mono-num text-xs font-bold mt-1">08 / 12</div>
              </div>
              <div className="rounded-xl bg-[#FFA95C] p-2.5">
                <div className="text-[10px] font-medium">Sick</div>
                <div className="font-mono-num text-xs font-bold mt-1">05 / 06</div>
              </div>
              <div className="rounded-xl bg-[#FF7FC6] p-2.5">
                <div className="text-[10px] font-medium">Earned</div>
                <div className="font-mono-num text-xs font-bold mt-1">14 / 18</div>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between pt-3 border-t border-[#E4E4EC] text-xs">
              <span className="text-[#6B6B7B]">Nov Payslip</span>
              <span className="font-mono-num font-semibold">₹84,500 · <StatusPill tone="ok">Paid</StatusPill></span>
            </div>
          </div>
        </section>

        {/* Three Brand-Colored Feature Tiles */}
        <section id="features" className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-[#BBB2F7] rounded-[20px] p-6">
            <div className="text-xs font-mono-num font-medium mb-2">01 · EVENT-SOURCED TIME</div>
            <h2 className="text-lg font-bold">Attendance that survives refreshes</h2>
            <p className="text-xs mt-2 leading-relaxed">
              Server-timestamped check-ins, multiple breaks, idempotent punches, and regularisation
              approvals feed directly into monthly payroll.
            </p>
          </div>
          <div className="bg-[#FFA95C] rounded-[20px] p-6">
            <div className="text-xs font-mono-num font-medium mb-2">02 · INDIA STATUTORY PAYROLL</div>
            <h2 className="text-lg font-bold">Locked runs, clear payslips</h2>
            <p className="text-xs mt-2 leading-relaxed">
              Versioned CTC structures, automatic PF, ESI, Karnataka PT, and New Regime TDS
              estimates with immutable locked runs and independent payment status.
            </p>
          </div>
          <div className="bg-[#FF7FC6] rounded-[20px] p-6">
            <div className="text-xs font-mono-num font-medium mb-2">03 · PRIVATE VAULT &amp; DPDP</div>
            <h2 className="text-lg font-bold">Zero-trust tenant isolation</h2>
            <p className="text-xs mt-2 leading-relaxed">
              KYC &amp; PAN proofs stored off-root behind HMAC short-lived URLs, field-level salary
              masking, and DPDP Act 2023 export &amp; erasure workflows.
            </p>
          </div>
        </section>

        {/* Pricing Section */}
        <PricingCalculator plans={plans} />

        {/* Security & Demo Split */}
        <section id="security" className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="bg-white rounded-[24px] border border-[#E4E4EC] p-7">
            <div className="flex items-center justify-between mb-4">
              <span className="rounded-full bg-[#D3F6E0] text-[#1E7A47] px-3 py-1 text-xs font-medium">
                Security-First Architecture
              </span>
              <HeroDeskIllustration />
            </div>
            <h3 className="text-xl font-bold mb-3">Built for HR confidentiality</h3>
            <ul className="space-y-2.5 text-xs text-[#0E0E12]">
              <li><b>Strict Tenant Isolation:</b> Every query derives tenant scope exclusively from verified server-side session cookies.</li>
              <li><b>Field-Level RBAC:</b> Salary, PAN, and bank details are stripped or masked before leaving API handlers for unauthorized roles.</li>
              <li><b>Private Document Vault:</b> Files never sit in public directories; downloads require short-lived HMAC-SHA256 signed tokens.</li>
              <li><b>Customer-Approved Support:</b> Platform owners cannot view employee PII without an approved, time-boxed support impersonation token.</li>
              <li><b>Immutable Audit Trail:</b> Every punch, leave decision, salary revision, payroll lock, and DPDP erasure is logged with before/after snapshots.</li>
            </ul>
          </div>

          <LeadCaptureForm />
        </section>
      </main>
    </div>
  );
}

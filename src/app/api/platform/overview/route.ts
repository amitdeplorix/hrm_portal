import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requirePlatformSession } from "@/lib/security/auth";

export async function GET() {
  ensureSeeded();
  const auth = await requirePlatformSession();
  if (!auth.ok) return auth.response;

  const db = getDb();

  // Strictly aggregate metadata — never employee PII
  const tenants = db
    .prepare(
      `SELECT t.id, t.slug, t.name, t.status, t.seat_limit, t.trial_ends_at, t.setup_completed, t.created_at,
        sp.code AS plan_code, sp.name AS plan_name, sp.price_per_seat_inr, sp.base_fee_inr,
        (SELECT COUNT(*) FROM employees e WHERE e.tenant_id = t.id AND e.is_active = 1) AS active_employees,
        s.amount_inr AS mrr_inr, s.status AS subscription_status
       FROM tenants t
       JOIN subscription_plans sp ON sp.id = t.plan_id
       LEFT JOIN subscriptions s ON s.tenant_id = t.id
       ORDER BY t.created_at DESC`
    )
    .all() as Array<{
    id: string;
    slug: string;
    name: string;
    status: string;
    seat_limit: number;
    trial_ends_at: string | null;
    setup_completed: number;
    created_at: string;
    plan_code: string;
    plan_name: string;
    active_employees: number;
    mrr_inr: number | null;
    subscription_status: string | null;
  }>;

  const plans = db
    .prepare(`SELECT * FROM subscription_plans ORDER BY price_per_seat_inr ASC`)
    .all();

  const leads = db
    .prepare(`SELECT * FROM leads ORDER BY created_at DESC LIMIT 50`)
    .all();

  const impersonationSessions = db
    .prepare(
      `SELECT sis.*, t.name AS tenant_name
       FROM support_impersonation_sessions sis
       JOIN tenants t ON t.id = sis.target_tenant_id
       ORDER BY sis.created_at DESC LIMIT 20`
    )
    .all();

  const totalMrrInr = tenants.reduce((acc, t) => acc + (t.mrr_inr ?? 0), 0);
  const activeCompanies = tenants.filter((t) => t.status === "ACTIVE").length;
  const trialCompanies = tenants.filter((t) => t.status === "TRIAL").length;

  return NextResponse.json({
    metrics: {
      totalCompanies: tenants.length,
      activeCompanies,
      trialCompanies,
      totalMrrInr,
      openLeads: (leads as Array<{ status: string }>).filter((l) => l.status === "NEW" || l.status === "DEMO_BOOKED").length,
    },
    tenants,
    plans,
    leads,
    impersonationSessions,
  });
}

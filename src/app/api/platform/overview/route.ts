import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requirePlatformSession } from "@/lib/security/auth";

export async function GET() {
  await ensureSeeded();
  const auth = await requirePlatformSession();
  if (!auth.ok) return auth.response;

  const db = await getDb();

  // Strictly aggregate metadata — never employee PII
  const tenants = await db.all<{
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
  }>(
    `SELECT t.id, t.slug, t.name, t.status, t.seat_limit, t.trial_ends_at, t.setup_completed, t.created_at,
      sp.code AS plan_code, sp.name AS plan_name, sp.price_per_seat_inr, sp.base_fee_inr,
      (SELECT COUNT(*) FROM employees e WHERE e.tenant_id = t.id AND e.is_active = 1) AS active_employees,
      s.amount_inr AS mrr_inr, s.status AS subscription_status
     FROM tenants t
     JOIN subscription_plans sp ON sp.id = t.plan_id
     LEFT JOIN subscriptions s ON s.tenant_id = t.id
     ORDER BY t.created_at DESC`
  );

  const plans = await db.all(`SELECT * FROM subscription_plans ORDER BY price_per_seat_inr ASC`);

  const impersonationSessions = await db.all(
    `SELECT sis.*, t.name AS tenant_name
     FROM support_impersonation_sessions sis
     JOIN tenants t ON t.id = sis.target_tenant_id
     ORDER BY sis.created_at DESC LIMIT 20`
  );

  const totalMrrInr = tenants.reduce((acc, t) => acc + (t.mrr_inr ?? 0), 0);
  const activeCompanies = tenants.filter((t) => t.status === "ACTIVE").length;
  const trialCompanies = tenants.filter((t) => t.status === "TRIAL").length;

  return NextResponse.json({
    metrics: {
      totalCompanies: tenants.length,
      activeCompanies,
      trialCompanies,
      totalMrrInr,
    },
    tenants,
    plans,
    impersonationSessions,
  });
}

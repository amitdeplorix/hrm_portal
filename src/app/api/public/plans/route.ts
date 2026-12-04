import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";

export async function GET() {
  ensureSeeded();
  const db = getDb();
  const plans = db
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

  return NextResponse.json({
    plans: plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      pricePerSeatInr: p.price_per_seat_inr,
      baseFeeInr: p.base_fee_inr,
      maxSeats: p.max_seats,
      trialDays: p.trial_days,
      features: JSON.parse(p.features_json) as string[],
    })),
  });
}

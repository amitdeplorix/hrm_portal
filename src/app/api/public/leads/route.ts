import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { newId } from "@/lib/security/crypto";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

const leadSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(200),
  company: z.string().min(2).max(160),
  companySize: z.string().max(40).optional().default("1-50"),
  phone: z.string().max(40).optional().default(""),
  message: z.string().max(2000).optional().default(""),
  source: z.string().max(80).optional().default("website"),
  utmSource: z.string().max(80).optional().default(""),
});

export async function POST(req: NextRequest) {
  ensureSeeded();
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`lead:${ip}`, 8, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const parsed = await parseJsonBody(req, leadSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const id = newId("lead");
  db.prepare(
    `INSERT INTO leads (id, name, email, company, company_size, phone, message, source, utm_source, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?)`
  ).run(
    id,
    parsed.data.name.trim(),
    parsed.data.email.trim().toLowerCase(),
    parsed.data.company.trim(),
    parsed.data.companySize,
    parsed.data.phone.trim(),
    parsed.data.message.trim(),
    parsed.data.source,
    parsed.data.utmSource,
    new Date().toISOString()
  );

  return NextResponse.json({ ok: true, leadId: id }, { status: 201 });
}

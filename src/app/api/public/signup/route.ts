import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { provisionNewTenant } from "@/lib/domain/tenant-provisioning";
import { attachSessionCookie, createUserSession } from "@/lib/security/auth";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

const signupSchema = z.object({
  companyName: z.string().min(2).max(160),
  companySize: z.string().max(40).optional().default("1-50"),
  adminName: z.string().min(2).max(120),
  adminEmail: z.string().email().max(200),
  adminPassword: z.string().min(8).max(120),
  planCode: z.enum(["STARTER", "GROWTH", "ENTERPRISE"]).optional().default("GROWTH"),
  city: z.string().max(80).optional().default("Bengaluru"),
  state: z.string().max(80).optional().default("Karnataka"),
});

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`signup:${ip}`, 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many signup attempts" }, { status: 429 });
  }

  const parsed = await parseJsonBody(req, signupSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const provisioned = await withTransaction((db) => provisionNewTenant(db, parsed.data));
    const { rawToken, expiresAt } = await createUserSession({
      userId: provisioned.userId,
      tenantId: provisioned.tenantId,
      ipAddress: ip,
      userAgent: req.headers.get("user-agent") ?? "",
    });

    const res = NextResponse.json(
      {
        ok: true,
        tenantId: provisioned.tenantId,
        slug: provisioned.slug,
        redirectTo: "/app/settings?wizard=1",
      },
      { status: 201 }
    );
    attachSessionCookie(res, rawToken, expiresAt, req);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Signup failed";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

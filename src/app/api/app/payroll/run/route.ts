import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { runOrRecalculatePayroll } from "@/lib/domain/payroll";

const runSchema = z.object({
  periodMonth: z.string().regex(/^\d{4}-\d{2}$/),
});

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession("PAYROLL_RUN");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const parsed = await parseJsonBody(req, runSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await runOrRecalculatePayroll({
      tenantId: session.tenantId,
      periodMonth: parsed.data.periodMonth,
      actorUserId: session.userId,
      actorRole: session.role,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to run payroll";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

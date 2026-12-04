import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { writeAuditLog } from "@/lib/security/audit";

const decideExpenseSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "REIMBURSED"]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  ensureSeeded();
  const auth = await requireTenantSession("EXPENSE_APPROVE");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const parsed = await parseJsonBody(req, decideExpenseSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const claim = db
    .prepare(`SELECT id, status FROM expense_claims WHERE id = ? AND tenant_id = ?`)
    .get(id, session.tenantId) as { id: string; status: string } | undefined;
  if (!claim) {
    return NextResponse.json({ error: "Expense claim not found" }, { status: 404 });
  }

  db.prepare(`UPDATE expense_claims SET status = ?, reviewed_by_user_id = ? WHERE id = ? AND tenant_id = ?`).run(
    parsed.data.status,
    session.userId,
    id,
    session.tenantId
  );

  writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: `EXPENSE_${parsed.data.status}`,
    entityType: "expense_claim",
    entityId: id,
    before: { status: claim.status },
    after: { status: parsed.data.status },
  });

  return NextResponse.json({ ok: true, status: parsed.data.status });
}

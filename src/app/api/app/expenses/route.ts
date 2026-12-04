import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const expenseSchema = z.object({
  category: z.string().min(2).max(80),
  amountInr: z.number().int().min(1).max(1000000),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().min(4).max(400),
});

export async function POST(req: NextRequest) {
  ensureSeeded();
  const auth = await requireTenantSession("EXPENSE_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  if (!session.employeeId) {
    return NextResponse.json({ error: "No employee record linked" }, { status: 400 });
  }

  const parsed = await parseJsonBody(req, expenseSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const id = newId("exp");
  db.prepare(
    `INSERT INTO expense_claims (id, tenant_id, employee_id, category, amount_inr, expense_date, description, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
  ).run(
    id,
    session.tenantId,
    session.employeeId,
    parsed.data.category.trim(),
    parsed.data.amountInr,
    parsed.data.expenseDate,
    parsed.data.description.trim(),
    new Date().toISOString()
  );

  writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "EXPENSE_SUBMITTED",
    entityType: "expense_claim",
    entityId: id,
    after: parsed.data,
  });

  return NextResponse.json({ ok: true, id }, { status: 201 });
}

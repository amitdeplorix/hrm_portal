import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const ticketSchema = z.object({
  category: z.string().min(2).max(60),
  subject: z.string().min(4).max(160),
  description: z.string().min(5).max(1500),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
});

export async function POST(req: NextRequest) {
  ensureSeeded();
  const auth = await requireTenantSession("HELPDESK_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  if (!session.employeeId) {
    return NextResponse.json({ error: "No employee record linked" }, { status: 400 });
  }

  const parsed = await parseJsonBody(req, ticketSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const cnt = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM helpdesk_tickets WHERE tenant_id = ?`).get(session.tenantId) as { cnt: number }
  ).cnt;
  const code = `HD-${105 + cnt}`;
  const id = newId("tkt");

  db.prepare(
    `INSERT INTO helpdesk_tickets (id, tenant_id, ticket_code, employee_id, category, subject, description, priority, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`
  ).run(
    id,
    session.tenantId,
    code,
    session.employeeId,
    parsed.data.category.trim(),
    parsed.data.subject.trim(),
    parsed.data.description.trim(),
    parsed.data.priority,
    new Date().toISOString()
  );

  writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "HELPDESK_TICKET_CREATED",
    entityType: "helpdesk_ticket",
    entityId: id,
    after: { code, subject: parsed.data.subject },
  });

  return NextResponse.json({ ok: true, id, ticketCode: code }, { status: 201 });
}

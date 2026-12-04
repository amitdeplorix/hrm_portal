import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const applyLeaveSchema = z.object({
  leaveTypeId: z.string().min(2),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isHalfDay: z.boolean().optional().default(false),
  reason: z.string().min(3).max(500),
});

export async function GET() {
  ensureSeeded();
  const auth = await requireTenantSession("LEAVE_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const db = getDb();
  const leaveTypes = db
    .prepare(`SELECT id, code, name, annual_quota, paid, color_token FROM leave_types WHERE tenant_id = ?`)
    .all(session.tenantId);

  const balances = session.employeeId
    ? db
        .prepare(
          `SELECT lb.id, lt.id AS leave_type_id, lt.code, lt.name, lt.color_token, lb.allocated, lb.used, lb.pending
           FROM leave_balances lb
           JOIN leave_types lt ON lt.id = lb.leave_type_id
           WHERE lb.tenant_id = ? AND lb.employee_id = ? AND lb.year = 2026`
        )
        .all(session.tenantId, session.employeeId)
    : [];

  const canApprove = hasPermission(session.role, "LEAVE_APPROVE");
  const requests = canApprove
    ? db
        .prepare(
          `SELECT lr.*, e.full_name, e.employee_code, d.name AS department_name, lt.name AS leave_type_name, lt.code AS leave_code
           FROM leave_requests lr
           JOIN employees e ON e.id = lr.employee_id
           LEFT JOIN departments d ON d.id = e.department_id
           JOIN leave_types lt ON lt.id = lr.leave_type_id
           WHERE lr.tenant_id = ?
           ORDER BY lr.created_at DESC`
        )
        .all(session.tenantId)
    : db
        .prepare(
          `SELECT lr.*, e.full_name, e.employee_code, d.name AS department_name, lt.name AS leave_type_name, lt.code AS leave_code
           FROM leave_requests lr
           JOIN employees e ON e.id = lr.employee_id
           LEFT JOIN departments d ON d.id = e.department_id
           JOIN leave_types lt ON lt.id = lr.leave_type_id
           WHERE lr.tenant_id = ? AND lr.employee_id = ?
           ORDER BY lr.created_at DESC`
        )
        .all(session.tenantId, session.employeeId ?? "");

  const holidays = db
    .prepare(`SELECT * FROM holidays WHERE tenant_id = ? ORDER BY holiday_date ASC`)
    .all(session.tenantId);

  return NextResponse.json({ leaveTypes, balances, requests, holidays, canApprove });
}

export async function POST(req: NextRequest) {
  ensureSeeded();
  const auth = await requireTenantSession("LEAVE_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  if (!session.employeeId) {
    return NextResponse.json({ error: "No employee record linked" }, { status: 400 });
  }

  const parsed = await parseJsonBody(req, applyLeaveSchema);
  if (!parsed.ok) return parsed.response;

  const startMs = Date.parse(parsed.data.startDate);
  const endMs = Date.parse(parsed.data.endDate);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    return NextResponse.json({ error: "End date must be on or after start date" }, { status: 400 });
  }

  const daysCount = parsed.data.isHalfDay
    ? 0.5
    : Math.floor((endMs - startMs) / 86400000) + 1;

  try {
    const reqId = withTransaction((db) => {
      const lt = db
        .prepare(`SELECT id, paid, name FROM leave_types WHERE id = ? AND tenant_id = ?`)
        .get(parsed.data.leaveTypeId, session.tenantId) as
        | { id: string; paid: number; name: string }
        | undefined;
      if (!lt) throw new Error("Leave type not found");

      if (lt.paid === 1) {
        const bal = db
          .prepare(
            `SELECT id, allocated, used, pending FROM leave_balances
             WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = 2026`
          )
          .get(session.tenantId, session.employeeId!, lt.id) as
          | { id: string; allocated: number; used: number; pending: number }
          | undefined;

        const available = bal ? bal.allocated - bal.used - bal.pending : 0;
        if (available < daysCount) {
          throw new Error(`Insufficient ${lt.name} balance (${available} available, ${daysCount} requested)`);
        }

        if (bal) {
          db.prepare(`UPDATE leave_balances SET pending = pending + ? WHERE id = ? AND tenant_id = ?`).run(
            daysCount,
            bal.id,
            session.tenantId
          );
        }
      }

      const id = newId("lr");
      db.prepare(
        `INSERT INTO leave_requests (
          id, tenant_id, employee_id, leave_type_id, start_date, end_date,
          days_count, is_half_day, reason, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
      ).run(
        id,
        session.tenantId,
        session.employeeId!,
        lt.id,
        parsed.data.startDate,
        parsed.data.endDate,
        daysCount,
        parsed.data.isHalfDay ? 1 : 0,
        parsed.data.reason.trim(),
        new Date().toISOString()
      );

      writeAuditLog({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorRole: session.role,
        action: "LEAVE_APPLIED",
        entityType: "leave_request",
        entityId: id,
        after: { ...parsed.data, daysCount },
      });

      return id;
    });

    return NextResponse.json({ ok: true, id: reqId, daysCount }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to apply leave";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

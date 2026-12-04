import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import { writeAuditLog } from "@/lib/security/audit";

const actionSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED", "CANCELLED"]),
  rejectionReason: z.string().max(300).optional().default(""),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  ensureSeeded();
  const auth = await requireTenantSession("LEAVE_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const parsed = await parseJsonBody(req, actionSchema);
  if (!parsed.ok) return parsed.response;

  if (parsed.data.decision !== "CANCELLED" && !hasPermission(session.role, "LEAVE_APPROVE")) {
    return NextResponse.json({ error: "Forbidden: missing LEAVE_APPROVE" }, { status: 403 });
  }

  try {
    withTransaction((db) => {
      const lr = db
        .prepare(
          `SELECT lr.*, lt.paid FROM leave_requests lr
           JOIN leave_types lt ON lt.id = lr.leave_type_id
           WHERE lr.id = ? AND lr.tenant_id = ?`
        )
        .get(id, session.tenantId) as
        | {
            id: string;
            employee_id: string;
            leave_type_id: string;
            days_count: number;
            status: string;
            paid: number;
          }
        | undefined;

      if (!lr) throw new Error("NOT_FOUND");
      if (parsed.data.decision === "CANCELLED" && lr.employee_id !== session.employeeId && !hasPermission(session.role, "LEAVE_APPROVE")) {
        throw new Error("FORBIDDEN");
      }
      if (lr.status !== "PENDING") {
        throw new Error(`Leave request is already ${lr.status}`);
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE leave_requests
         SET status = ?, approver_user_id = ?, rejection_reason = ?, reviewed_at = ?
         WHERE id = ? AND tenant_id = ?`
      ).run(
        parsed.data.decision,
        session.userId,
        parsed.data.rejectionReason,
        now,
        id,
        session.tenantId
      );

      if (lr.paid === 1) {
        if (parsed.data.decision === "APPROVED") {
          db.prepare(
            `UPDATE leave_balances
             SET pending = MAX(0, pending - ?), used = used + ?
             WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = 2026`
          ).run(lr.days_count, lr.days_count, session.tenantId, lr.employee_id, lr.leave_type_id);
        } else {
          db.prepare(
            `UPDATE leave_balances
             SET pending = MAX(0, pending - ?)
             WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND year = 2026`
          ).run(lr.days_count, session.tenantId, lr.employee_id, lr.leave_type_id);
        }
      }

      writeAuditLog({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorRole: session.role,
        action: `LEAVE_${parsed.data.decision}`,
        entityType: "leave_request",
        entityId: id,
        before: { status: lr.status },
        after: { status: parsed.data.decision, rejectionReason: parsed.data.rejectionReason },
      });
    });

    return NextResponse.json({ ok: true, status: parsed.data.decision });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed";
    if (msg === "NOT_FOUND") return NextResponse.json({ error: "Leave request not found" }, { status: 404 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

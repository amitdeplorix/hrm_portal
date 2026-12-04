import { NextRequest, NextResponse } from "next/server";
import { getDb, withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { guardMutationOrigin } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { writeAuditLog } from "@/lib/security/audit";

/**
 * Fulfill a DPDP Act 2023 Data Subject Request (Export personal data bundle or Erasure/Anonymization).
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  ensureSeeded();
  const originErr = guardMutationOrigin(req);
  if (originErr) return originErr;

  const auth = await requireTenantSession("DPDP_ADMIN");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  try {
    const result = withTransaction((db) => {
      const dsr = db
        .prepare(`SELECT * FROM data_requests WHERE id = ? AND tenant_id = ?`)
        .get(id, session.tenantId) as
        | { id: string; employee_id: string; request_type: "EXPORT" | "ERASURE"; status: string }
        | undefined;
      if (!dsr) throw new Error("NOT_FOUND");

      const emp = db
        .prepare(`SELECT * FROM employees WHERE id = ? AND tenant_id = ?`)
        .get(dsr.employee_id, session.tenantId) as Record<string, unknown> | undefined;
      if (!emp) throw new Error("NOT_FOUND");

      const now = new Date().toISOString();
      if (dsr.request_type === "EXPORT") {
        const attendance = db
          .prepare(`SELECT work_date, event_type, occurred_at FROM attendance_events WHERE tenant_id = ? AND employee_id = ?`)
          .all(session.tenantId, dsr.employee_id);
        const leaves = db
          .prepare(`SELECT start_date, end_date, days_count, status FROM leave_requests WHERE tenant_id = ? AND employee_id = ?`)
          .all(session.tenantId, dsr.employee_id);
        const consents = db
          .prepare(`SELECT purpose, version, granted, created_at FROM consent_records WHERE tenant_id = ? AND user_id = ?`)
          .all(session.tenantId, String(emp.user_id ?? ""));

        db.prepare(
          `UPDATE data_requests SET status = 'COMPLETED', completed_by_user_id = ?, completed_at = ?, resolution_note = 'Personal JSON bundle exported'
           WHERE id = ? AND tenant_id = ?`
        ).run(session.userId, now, id, session.tenantId);

        writeAuditLog({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorRole: session.role,
          action: "DPDP_EXPORT_FULFILLED",
          entityType: "data_request",
          entityId: id,
        });

        return {
          type: "EXPORT" as const,
          exportBundle: {
            exportedAt: now,
            employee: {
              employeeCode: emp.employee_code,
              fullName: emp.full_name,
              workEmail: emp.work_email,
              joiningDate: emp.joining_date,
              lifecycleStatus: emp.lifecycle_status,
            },
            attendance,
            leaves,
            consents,
          },
        };
      }

      // ERASURE: Prevent self-erasure lockout during admin fulfillment
      if (dsr.employee_id === session.employeeId) {
        throw new Error("Cannot fulfill an erasure request on your own active administrator account");
      }

      // ERASURE: Anonymize personal PII while retaining statutory non-PII financial ledger integrity
      const anonTag = `ERASED-${dsr.employee_id.slice(-6)}`;
      db.prepare(
        `UPDATE employees
         SET full_name = ?, preferred_name = '', personal_email = '', phone = '',
             dob = '', address = '', emergency_contact_name = '', emergency_contact_phone = '',
             lifecycle_status = 'Exited', is_active = 0
         WHERE id = ? AND tenant_id = ?`
      ).run(anonTag, dsr.employee_id, session.tenantId);

      if (emp.user_id) {
        db.prepare(`UPDATE users SET full_name = ?, is_active = 0 WHERE id = ? AND tenant_id = ?`).run(
          anonTag,
          String(emp.user_id),
          session.tenantId
        );
      }

      db.prepare(
        `UPDATE data_requests SET status = 'COMPLETED', completed_by_user_id = ?, completed_at = ?, resolution_note = 'Personal PII anonymized per DPDP Act 2023'
         WHERE id = ? AND tenant_id = ?`
      ).run(session.userId, now, id, session.tenantId);

      writeAuditLog({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorRole: session.role,
        action: "DPDP_ERASURE_FULFILLED",
        entityType: "data_request",
        entityId: id,
        after: { anonymizedEmployeeId: dsr.employee_id },
      });

      return { type: "ERASURE" as const, anonymized: true };
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed";
    if (msg === "NOT_FOUND") return NextResponse.json({ error: "Data request not found" }, { status: 404 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

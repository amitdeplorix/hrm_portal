import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession, revokeAllUserSessions } from "@/lib/security/auth";
import { hasPermission, RawEmployeeRecord, sanitizeEmployeeForViewer } from "@/lib/security/rbac";
import { createShortLivedDownloadUrl } from "@/lib/security/vault";
import { hashPassword, newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const patchEmployeeSchema = z.object({
  employeeCode: z.string().min(2).max(30).optional(),
  workEmail: z.string().email().max(200).optional(),
  newPassword: z.string().min(8).max(120).optional(),
  lifecycleStatus: z
    .enum(["Pre-joining", "Onboarding", "Active", "Probation", "Confirmed", "Notice", "Exited", "Alumni"])
    .optional(),
  phone: z.string().max(40).optional(),
  address: z.string().max(300).optional(),
  salaryRevision: z
    .object({
      annualCtcInr: z.number().int().min(120000).max(50000000),
      effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().min(3).max(200),
    })
    .optional(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const auth = await requireTenantSession("EMPLOYEE_DIRECTORY_READ");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const db = await getDb();
  const row = await db.get<RawEmployeeRecord>(
    `SELECT e.*,
      d.name AS department_name,
      dsg.title AS designation_title,
      m.full_name AS manager_name,
      wl.name AS location_name,
      s.name AS shift_name,
      s.start_time AS shift_start,
      s.end_time AS shift_end,
      b.account_holder AS bank_account_holder,
      b.bank_name,
      b.account_number AS bank_account_number,
      b.ifsc_code AS bank_ifsc_code,
      st.pan,
      st.uan_pf,
      st.esic_number,
      st.tax_regime,
      st.kyc_verified,
      sv.annual_ctc_inr,
      sv.monthly_basic_inr,
      sv.monthly_hra_inr,
      sv.monthly_special_inr,
      sv.monthly_conveyance_inr
    FROM employees e
    LEFT JOIN departments d ON d.id = e.department_id
    LEFT JOIN designations dsg ON dsg.id = e.designation_id
    LEFT JOIN employees m ON m.id = e.manager_employee_id
    LEFT JOIN work_locations wl ON wl.id = e.work_location_id
    LEFT JOIN shifts s ON s.id = e.shift_id
    LEFT JOIN employee_bank_details b ON b.employee_id = e.id AND b.tenant_id = e.tenant_id
    LEFT JOIN employee_statutory_details st ON st.employee_id = e.id AND st.tenant_id = e.tenant_id
    LEFT JOIN employee_salary_versions sv ON sv.employee_id = e.id AND sv.tenant_id = e.tenant_id AND sv.is_current = 1
    WHERE e.id = ? AND e.tenant_id = ?`,
    id,
    session.tenantId
  );

  if (!row) {
    return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  }

  const viewer = { userId: session.userId, role: session.role, employeeId: session.employeeId };
  const employee = sanitizeEmployeeForViewer(row, viewer);
  const isSelfOrAdmin = session.employeeId === row.id || hasPermission(session.role, "DOCUMENT_ADMIN");

  const rawDocs = isSelfOrAdmin
    ? await db.all<{
        id: string;
        category: string;
        title: string;
        file_name: string;
        verification_status: string;
        created_at: string;
      }>(
        `SELECT id, category, title, file_name, verification_status, created_at
         FROM documents WHERE tenant_id = ? AND employee_id = ? ORDER BY created_at DESC`,
        session.tenantId,
        row.id
      )
    : [];

  const documents = rawDocs.map((d) => ({
    id: d.id,
    category: d.category,
    title: d.title,
    fileName: d.file_name,
    verificationStatus: d.verification_status,
    createdAt: d.created_at,
    downloadUrl: createShortLivedDownloadUrl({
      docId: d.id,
      tenantId: session.tenantId,
      userId: session.userId,
    }),
  }));

  const letters = isSelfOrAdmin
    ? await db.all(
        `SELECT id, letter_type, title, body_markdown, issued_at
         FROM generated_letters WHERE tenant_id = ? AND employee_id = ? ORDER BY issued_at DESC`,
        session.tenantId,
        row.id
      )
    : [];

  return NextResponse.json({ employee, documents, letters });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const parsed = await parseJsonBody(req, patchEmployeeSchema);
  if (!parsed.ok) return parsed.response;

  const isSelf = session.employeeId === id;
  if (
    (parsed.data.lifecycleStatus || parsed.data.employeeCode || parsed.data.workEmail || parsed.data.newPassword) &&
    !hasPermission(session.role, "EMPLOYEE_WRITE")
  ) {
    return NextResponse.json({ error: "Forbidden: HR Admin access required" }, { status: 403 });
  }
  if (parsed.data.salaryRevision && !hasPermission(session.role, "EMPLOYEE_SALARY_WRITE")) {
    return NextResponse.json({ error: "Forbidden: cannot revise salary" }, { status: 403 });
  }
  if (!isSelf && !hasPermission(session.role, "EMPLOYEE_WRITE") && !parsed.data.salaryRevision) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    await withTransaction(async (db) => {
      const existing = await db.get<{
        id: string;
        user_id: string | null;
        employee_code: string;
        work_email: string;
        lifecycle_status: string;
        phone: string;
        address: string;
      }>(
        `SELECT id, user_id, employee_code, work_email, lifecycle_status, phone, address FROM employees WHERE id = ? AND tenant_id = ?`,
        id,
        session.tenantId
      );
      if (!existing) throw new Error("NOT_FOUND");

      if (parsed.data.workEmail) {
        const nextEmail = parsed.data.workEmail.trim().toLowerCase();
        const dupUser = await db.get<{ id: string }>(
          `SELECT id FROM users WHERE lower(email) = ? AND id != COALESCE(?, '')`,
          nextEmail,
          existing.user_id
        );
        if (dupUser) throw new Error(`Email ${nextEmail} is already registered to another user`);

        await db.run(
          `UPDATE employees SET work_email = ? WHERE id = ? AND tenant_id = ?`,
          nextEmail,
          id,
          session.tenantId
        );
        if (existing.user_id) {
          await db.run(
            `UPDATE users SET email = ? WHERE id = ? AND tenant_id = ?`,
            nextEmail,
            existing.user_id,
            session.tenantId
          );
        }
        await writeAuditLog({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorRole: session.role,
          action: "EMPLOYEE_EMAIL_UPDATED",
          entityType: "employee",
          entityId: id,
          before: { workEmail: existing.work_email },
          after: { workEmail: nextEmail },
        });
      }

      if (parsed.data.employeeCode) {
        const nextCode = parsed.data.employeeCode.trim().toUpperCase();
        const dup = await db.get<{ id: string }>(
          `SELECT id FROM employees WHERE tenant_id = ? AND upper(employee_code) = ? AND id != ?`,
          session.tenantId,
          nextCode,
          id
        );
        if (dup) throw new Error(`Employee ID ${nextCode} is already assigned`);
        await db.run(
          `UPDATE employees SET employee_code = ? WHERE id = ? AND tenant_id = ?`,
          nextCode,
          id,
          session.tenantId
        );
        await writeAuditLog({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorRole: session.role,
          action: "EMPLOYEE_CODE_UPDATED",
          entityType: "employee",
          entityId: id,
          before: { employeeCode: existing.employee_code },
          after: { employeeCode: nextCode },
        });
      }

      if (parsed.data.newPassword && existing.user_id) {
        await db.run(
          `UPDATE users SET password_hash = ? WHERE id = ? AND tenant_id = ?`,
          hashPassword(parsed.data.newPassword),
          existing.user_id,
          session.tenantId
        );
        await revokeAllUserSessions(existing.user_id);
        await writeAuditLog({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorRole: session.role,
          action: "EMPLOYEE_PASSWORD_RESET",
          entityType: "user",
          entityId: existing.user_id,
          after: { passwordUpdated: true },
        });
      }

      if (parsed.data.lifecycleStatus || parsed.data.phone !== undefined || parsed.data.address !== undefined) {
        await db.run(
          `UPDATE employees
           SET lifecycle_status = COALESCE(?, lifecycle_status),
               phone = COALESCE(?, phone),
               address = COALESCE(?, address)
           WHERE id = ? AND tenant_id = ?`,
          parsed.data.lifecycleStatus ?? null,
          parsed.data.phone ?? null,
          parsed.data.address ?? null,
          id,
          session.tenantId
        );

        await writeAuditLog({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorRole: session.role,
          action: "EMPLOYEE_UPDATED",
          entityType: "employee",
          entityId: id,
          before: { lifecycleStatus: existing.lifecycle_status, phone: existing.phone, address: existing.address },
          after: { lifecycleStatus: parsed.data.lifecycleStatus, phone: parsed.data.phone, address: parsed.data.address },
        });
      }

      if (parsed.data.salaryRevision) {
        const rev = parsed.data.salaryRevision;
        const prev = await db.get<{ id: string; annual_ctc_inr: number }>(
          `SELECT id, annual_ctc_inr FROM employee_salary_versions WHERE tenant_id = ? AND employee_id = ? AND is_current = 1`,
          session.tenantId,
          id
        );

        await db.run(
          `UPDATE employee_salary_versions SET is_current = 0 WHERE tenant_id = ? AND employee_id = ?`,
          session.tenantId,
          id
        );

        const monthly = Math.round(rev.annualCtcInr / 12);
        const basic = Math.round(monthly * 0.5);
        const hra = Math.round(monthly * 0.2);
        const conv = 1600;
        const spec = Math.max(0, monthly - basic - hra - conv);

        const svId = newId("sv");
        await db.run(
          `INSERT INTO employee_salary_versions (
            id, tenant_id, employee_id, effective_from, annual_ctc_inr,
            monthly_basic_inr, monthly_hra_inr, monthly_special_inr, monthly_conveyance_inr,
            pf_applicable, esi_applicable, pt_applicable, reason, approved_by_user_id, is_current, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, ?, ?, 1, ?)`,
          svId,
          session.tenantId,
          id,
          rev.effectiveFrom,
          rev.annualCtcInr,
          basic,
          hra,
          spec,
          conv,
          rev.reason,
          session.userId,
          new Date().toISOString()
        );

        await writeAuditLog({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorRole: session.role,
          action: "SALARY_REVISION_CREATED",
          entityType: "employee_salary_version",
          entityId: svId,
          before: prev ?? null,
          after: rev,
          reason: rev.reason,
        });
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Update failed";
    if (msg === "NOT_FOUND") {
      return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    }
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

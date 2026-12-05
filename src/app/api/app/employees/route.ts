import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { hashPassword, newId } from "@/lib/security/crypto";
import { RawEmployeeRecord, hasPermission, sanitizeEmployeeForViewer } from "@/lib/security/rbac";
import { writeAuditLog } from "@/lib/security/audit";

const createEmployeeSchema = z.object({
  fullName: z.string().min(2).max(120),
  workEmail: z.string().email().max(200),
  employeeCode: z.string().min(2).max(30).optional(),
  password: z.string().min(8).max(120).optional(),
  departmentId: z.string().optional(),
  designationTitle: z.string().min(2).max(80).default("Software Engineer"),
  employmentType: z.enum(["Full-Time", "Part-Time", "Contract", "Intern"]).default("Full-Time"),
  lifecycleStatus: z.enum(["Pre-joining", "Onboarding", "Active", "Probation", "Confirmed"]).default("Active"),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  annualCtcInr: z.number().int().min(120000).max(50000000).default(900000),
  role: z.enum(["EMPLOYEE", "HR_ADMIN"]).default("EMPLOYEE"),
});

export async function GET(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession("EMPLOYEE_DIRECTORY_READ");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const db = await getDb();
  const deptFilter = req.nextUrl.searchParams.get("departmentId") ?? "";
  const search = (req.nextUrl.searchParams.get("search") ?? "").trim().toLowerCase();

  const rows = await db.all<RawEmployeeRecord>(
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
    WHERE e.tenant_id = ? AND e.is_active = 1
    ORDER BY e.employee_code ASC`,
    session.tenantId
  );

  const departments = await db.all<{ id: string; name: string; code: string; employee_count: number }>(
    `SELECT d.id, d.name, d.code,
      (SELECT COUNT(*) FROM employees e WHERE e.tenant_id = d.tenant_id AND e.department_id = d.id AND e.is_active = 1) AS employee_count
     FROM departments d
     WHERE d.tenant_id = ?
     ORDER BY d.name ASC`,
    session.tenantId
  );

  const viewer = {
    userId: session.userId,
    role: session.role,
    employeeId: session.employeeId,
  };

  let sanitized = rows.map((r) => sanitizeEmployeeForViewer(r, viewer));
  if (deptFilter) {
    sanitized = sanitized.filter((e) => e.departmentId === deptFilter);
  }
  if (search) {
    sanitized = sanitized.filter(
      (e) =>
        e.fullName.toLowerCase().includes(search) ||
        e.employeeCode.toLowerCase().includes(search) ||
        e.workEmail.toLowerCase().includes(search) ||
        e.departmentName.toLowerCase().includes(search) ||
        e.designationTitle.toLowerCase().includes(search)
    );
  }

  return NextResponse.json({
    totalCount: rows.length,
    canManageEmployees: hasPermission(session.role, "EMPLOYEE_WRITE"),
    departments,
    employees: sanitized,
  });
}

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession("EMPLOYEE_WRITE");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const parsed = await parseJsonBody(req, createEmployeeSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const created = await withTransaction(async (db) => {
      const tenant = await db.get<{ seat_limit: number }>(
        `SELECT seat_limit FROM tenants WHERE id = ?`,
        session.tenantId
      );
      const countRow = await db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM employees WHERE tenant_id = ? AND is_active = 1`,
        session.tenantId
      );
      const currentCount = Number(countRow?.cnt ?? 0);

      if (tenant && currentCount >= tenant.seat_limit) {
        throw new Error(`Seat limit (${tenant.seat_limit}) reached. Upgrade your plan in Platform Console.`);
      }

      const email = parsed.data.workEmail.trim().toLowerCase();
      const dupUser = await db.get<{ id: string }>(`SELECT id FROM users WHERE lower(email) = ?`, email);
      if (dupUser) {
        throw new Error(`Email ${email} is already registered`);
      }

      const now = new Date().toISOString();
      const empId = newId("emp");
      const userId = newId("usr");
      const code =
        parsed.data.employeeCode?.trim().toUpperCase() ||
        `EMP-${String(currentCount + 1).padStart(3, "0")}`;

      const dupCode = await db.get<{ id: string }>(
        `SELECT id FROM employees WHERE tenant_id = ? AND upper(employee_code) = ?`,
        session.tenantId,
        code
      );
      if (dupCode) {
        throw new Error(`Employee ID ${code} already exists in this workspace`);
      }

      const initialPassword = parsed.data.password?.trim() || "DeploriX@2026";

      let deptId = parsed.data.departmentId;
      if (!deptId) {
        const firstDept = await db.get<{ id: string }>(
          `SELECT id FROM departments WHERE tenant_id = ? LIMIT 1`,
          session.tenantId
        );
        deptId = firstDept?.id;
      }

      let desig = await db.get<{ id: string }>(
        `SELECT id FROM designations WHERE tenant_id = ? AND lower(title) = lower(?)`,
        session.tenantId,
        parsed.data.designationTitle
      );
      if (!desig) {
        const did = newId("dsg");
        await db.run(
          `INSERT INTO designations (id, tenant_id, title, level, created_at) VALUES (?, ?, ?, 3, ?)`,
          did,
          session.tenantId,
          parsed.data.designationTitle,
          now
        );
        desig = { id: did };
      }

      const shift = await db.get<{ id: string }>(
        `SELECT id FROM shifts WHERE tenant_id = ? AND is_default = 1 LIMIT 1`,
        session.tenantId
      );
      const loc = await db.get<{ id: string }>(
        `SELECT id FROM work_locations WHERE tenant_id = ? LIMIT 1`,
        session.tenantId
      );

      await db.run(
        `INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        userId,
        session.tenantId,
        email,
        parsed.data.fullName.trim(),
        hashPassword(initialPassword),
        parsed.data.role,
        now
      );

      await db.run(
        `INSERT INTO employees (
          id, tenant_id, user_id, employee_code, full_name, work_email,
          department_id, designation_id, work_location_id, shift_id,
          joining_date, employment_type, lifecycle_status, is_active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        empId,
        session.tenantId,
        userId,
        code,
        parsed.data.fullName.trim(),
        email,
        deptId ?? null,
        desig.id,
        loc?.id ?? null,
        shift?.id ?? null,
        parsed.data.joiningDate,
        parsed.data.employmentType,
        parsed.data.lifecycleStatus,
        now
      );

      const monthly = Math.round(parsed.data.annualCtcInr / 12);
      const basic = Math.round(monthly * 0.5);
      const hra = Math.round(monthly * 0.2);
      const conv = 1600;
      const spec = Math.max(0, monthly - basic - hra - conv);

      await db.run(
        `INSERT INTO employee_salary_versions (
          id, tenant_id, employee_id, effective_from, annual_ctc_inr,
          monthly_basic_inr, monthly_hra_inr, monthly_special_inr, monthly_conveyance_inr,
          pf_applicable, esi_applicable, pt_applicable, reason, approved_by_user_id, is_current, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, 'New Hire Offer', ?, 1, ?)`,
        newId("sv"),
        session.tenantId,
        empId,
        parsed.data.joiningDate,
        parsed.data.annualCtcInr,
        basic,
        hra,
        spec,
        conv,
        session.userId,
        now
      );

      const leaveTypes = await db.all<{ id: string; annual_quota: number }>(
        `SELECT id, annual_quota FROM leave_types WHERE tenant_id = ?`,
        session.tenantId
      );
      for (const lt of leaveTypes) {
        await db.run(
          `INSERT INTO leave_balances (id, tenant_id, employee_id, leave_type_id, year, allocated, used, pending)
           VALUES (?, ?, ?, ?, 2026, ?, 0, 0)`,
          newId("lb"),
          session.tenantId,
          empId,
          lt.id,
          lt.annual_quota
        );
      }

      if (parsed.data.lifecycleStatus === "Probation") {
        await db.run(
          `INSERT INTO probation_reviews (id, tenant_id, employee_id, scheduled_date, outcome, created_at)
           VALUES (?, ?, ?, ?, 'PENDING', ?)`,
          newId("prob"),
          session.tenantId,
          empId,
          "2026-12-20",
          now
        );
      }

      await writeAuditLog({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorRole: session.role,
        action: "EMPLOYEE_CREATED",
        entityType: "employee",
        entityId: empId,
        after: { code, fullName: parsed.data.fullName, email },
      });

      return { empId, code };
    });

    return NextResponse.json({ ok: true, id: created.empId, employeeCode: created.code }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create employee";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

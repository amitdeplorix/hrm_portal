import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withTransaction } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { hashPassword, newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

const importSchema = z.object({
  csvText: z.string().min(5).max(200_000),
  dryRun: z.boolean().default(true),
});

const rowSchema = z.object({
  fullName: z.string().min(2).max(120),
  workEmail: z.string().email().max(200),
  department: z.string().min(2).max(80),
  designation: z.string().min(2).max(80),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  annualCtcInr: z.number().int().min(120000),
});

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession("EMPLOYEE_WRITE");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const parsed = await parseJsonBody(req, importSchema);
  if (!parsed.ok) return parsed.response;

  const lines = parsed.data.csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return NextResponse.json({ error: "CSV must include a header row and at least one employee row" }, { status: 400 });
  }

  const validRows: Array<z.infer<typeof rowSchema> & { lineNumber: number }> = [];
  const errors: Array<{ lineNumber: number; raw: string; error: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const [fullName, workEmail, department, designation, joiningDate, ctcRaw] = cols;
    const candidate = {
      fullName: fullName ?? "",
      workEmail: (workEmail ?? "").toLowerCase(),
      department: department ?? "",
      designation: designation ?? "",
      joiningDate: joiningDate ?? "",
      annualCtcInr: Number(ctcRaw),
    };
    const res = rowSchema.safeParse(candidate);
    if (!res.success) {
      errors.push({
        lineNumber: i + 1,
        raw: lines[i],
        error: res.error.issues.map((iss) => `${iss.path.join(".")}: ${iss.message}`).join("; "),
      });
    } else {
      validRows.push({ ...res.data, lineNumber: i + 1 });
    }
  }

  if (parsed.data.dryRun) {
    return NextResponse.json({
      dryRun: true,
      validCount: validRows.length,
      errorCount: errors.length,
      validPreview: validRows.slice(0, 20),
      errors,
    });
  }

  if (errors.length > 0) {
    return NextResponse.json(
      { error: "Fix CSV validation errors before committing", errorCount: errors.length, errors },
      { status: 400 }
    );
  }

  try {
    const importedIds = await withTransaction(async (db) => {
      const tenant = await db.get<{ seat_limit: number }>(
        `SELECT seat_limit FROM tenants WHERE id = ?`,
        session.tenantId
      );
      const countRow = await db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM employees WHERE tenant_id = ? AND is_active = 1`,
        session.tenantId
      );
      let currentCount = Number(countRow?.cnt ?? 0);

      if (tenant && currentCount + validRows.length > tenant.seat_limit) {
        throw new Error(`Importing ${validRows.length} rows exceeds seat limit (${tenant.seat_limit})`);
      }

      const shift = await db.get<{ id: string }>(
        `SELECT id FROM shifts WHERE tenant_id = ? AND is_default = 1 LIMIT 1`,
        session.tenantId
      );
      const now = new Date().toISOString();
      const created: string[] = [];

      for (const r of validRows) {
        const dup = await db.get<{ id: string }>(`SELECT id FROM users WHERE lower(email) = ?`, r.workEmail);
        if (dup) {
          throw new Error(`Line ${r.lineNumber}: email ${r.workEmail} already exists`);
        }

        let dept = await db.get<{ id: string }>(
          `SELECT id FROM departments WHERE tenant_id = ? AND lower(name) = lower(?)`,
          session.tenantId,
          r.department
        );
        if (!dept) {
          const did = newId("dep");
          await db.run(
            `INSERT INTO departments (id, tenant_id, name, code, created_at) VALUES (?, ?, ?, ?, ?)`,
            did,
            session.tenantId,
            r.department,
            r.department.slice(0, 3).toUpperCase(),
            now
          );
          dept = { id: did };
        }

        let desig = await db.get<{ id: string }>(
          `SELECT id FROM designations WHERE tenant_id = ? AND lower(title) = lower(?)`,
          session.tenantId,
          r.designation
        );
        if (!desig) {
          const dsid = newId("dsg");
          await db.run(
            `INSERT INTO designations (id, tenant_id, title, level, created_at) VALUES (?, ?, ?, 3, ?)`,
            dsid,
            session.tenantId,
            r.designation,
            now
          );
          desig = { id: dsid };
        }

        currentCount += 1;
        const empId = newId("emp");
        const usrId = newId("usr");
        const code = `EMP-${String(currentCount).padStart(3, "0")}`;

        await db.run(
          `INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, 'EMPLOYEE', 1, ?)`,
          usrId,
          session.tenantId,
          r.workEmail,
          r.fullName,
          hashPassword("DeploriX@2026"),
          now
        );

        await db.run(
          `INSERT INTO employees (
            id, tenant_id, user_id, employee_code, full_name, work_email,
            department_id, designation_id, shift_id, joining_date, employment_type, lifecycle_status, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Full-Time', 'Active', 1, ?)`,
          empId,
          session.tenantId,
          usrId,
          code,
          r.fullName,
          r.workEmail,
          dept.id,
          desig.id,
          shift?.id ?? null,
          r.joiningDate,
          now
        );

        const monthly = Math.round(r.annualCtcInr / 12);
        const basic = Math.round(monthly * 0.5);
        const hra = Math.round(monthly * 0.2);
        const conv = 1600;
        const spec = Math.max(0, monthly - basic - hra - conv);

        await db.run(
          `INSERT INTO employee_salary_versions (
            id, tenant_id, employee_id, effective_from, annual_ctc_inr,
            monthly_basic_inr, monthly_hra_inr, monthly_special_inr, monthly_conveyance_inr,
            pf_applicable, esi_applicable, pt_applicable, reason, approved_by_user_id, is_current, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, 'CSV Bulk Import', ?, 1, ?)`,
          newId("sv"),
          session.tenantId,
          empId,
          r.joiningDate,
          r.annualCtcInr,
          basic,
          hra,
          spec,
          conv,
          session.userId,
          now
        );

        created.push(empId);
      }

      await writeAuditLog({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorRole: session.role,
        action: "EMPLOYEE_CSV_IMPORT",
        entityType: "employee",
        entityId: "bulk",
        after: { importedCount: created.length },
      });

      return created;
    });

    return NextResponse.json({ ok: true, importedCount: importedIds.length }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "CSV import failed";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

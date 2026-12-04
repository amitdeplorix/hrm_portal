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
  ensureSeeded();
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
    const importedIds = withTransaction((db) => {
      const tenant = db
        .prepare(`SELECT seat_limit FROM tenants WHERE id = ?`)
        .get(session.tenantId) as { seat_limit: number };
      let currentCount = (
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM employees WHERE tenant_id = ? AND is_active = 1`)
          .get(session.tenantId) as { cnt: number }
      ).cnt;

      if (currentCount + validRows.length > tenant.seat_limit) {
        throw new Error(`Importing ${validRows.length} rows exceeds seat limit (${tenant.seat_limit})`);
      }

      const shift = db
        .prepare(`SELECT id FROM shifts WHERE tenant_id = ? AND is_default = 1 LIMIT 1`)
        .get(session.tenantId) as { id: string } | undefined;
      const now = new Date().toISOString();
      const created: string[] = [];

      for (const r of validRows) {
        const dup = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(r.workEmail);
        if (dup) {
          throw new Error(`Line ${r.lineNumber}: email ${r.workEmail} already exists`);
        }

        let dept = db
          .prepare(`SELECT id FROM departments WHERE tenant_id = ? AND lower(name) = lower(?)`)
          .get(session.tenantId, r.department) as { id: string } | undefined;
        if (!dept) {
          const did = newId("dep");
          db.prepare(`INSERT INTO departments (id, tenant_id, name, code, created_at) VALUES (?, ?, ?, ?, ?)`).run(
            did,
            session.tenantId,
            r.department,
            r.department.slice(0, 3).toUpperCase(),
            now
          );
          dept = { id: did };
        }

        let desig = db
          .prepare(`SELECT id FROM designations WHERE tenant_id = ? AND lower(title) = lower(?)`)
          .get(session.tenantId, r.designation) as { id: string } | undefined;
        if (!desig) {
          const dsid = newId("dsg");
          db.prepare(`INSERT INTO designations (id, tenant_id, title, level, created_at) VALUES (?, ?, ?, 3, ?)`).run(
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

        db.prepare(
          `INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, 'EMPLOYEE', 1, ?)`
        ).run(usrId, session.tenantId, r.workEmail, r.fullName, hashPassword("DeploriX@2026"), now);

        db.prepare(
          `INSERT INTO employees (
            id, tenant_id, user_id, employee_code, full_name, work_email,
            department_id, designation_id, shift_id, joining_date, employment_type, lifecycle_status, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Full-Time', 'Active', 1, ?)`
        ).run(empId, session.tenantId, usrId, code, r.fullName, r.workEmail, dept.id, desig.id, shift?.id ?? null, r.joiningDate, now);

        const monthly = Math.round(r.annualCtcInr / 12);
        const basic = Math.round(monthly * 0.5);
        const hra = Math.round(monthly * 0.2);
        const conv = 1600;
        const spec = Math.max(0, monthly - basic - hra - conv);

        db.prepare(
          `INSERT INTO employee_salary_versions (
            id, tenant_id, employee_id, effective_from, annual_ctc_inr,
            monthly_basic_inr, monthly_hra_inr, monthly_special_inr, monthly_conveyance_inr,
            pf_applicable, esi_applicable, pt_applicable, reason, approved_by_user_id, is_current, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, 'CSV Bulk Import', ?, 1, ?)`
        ).run(newId("sv"), session.tenantId, empId, r.joiningDate, r.annualCtcInr, basic, hra, spec, conv, session.userId, now);

        created.push(empId);
      }

      writeAuditLog({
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

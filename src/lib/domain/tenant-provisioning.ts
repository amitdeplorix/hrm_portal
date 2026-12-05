import type { DbExecutor } from "@/db/client";
import { hashPassword, newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

export interface ProvisionTenantParams {
  companyName: string;
  legalName?: string;
  industry?: string;
  companySize?: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  planCode?: string;
  city?: string;
  state?: string;
}

export function slugifyCompany(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  return `${base || "company"}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function provisionNewTenant(db: DbExecutor, params: ProvisionTenantParams) {
  const now = new Date();
  const nowIso = now.toISOString();
  const planCode = params.planCode ?? "GROWTH";
  const plan = await db.get<{ id: string; max_seats: number; trial_days: number }>(
    `SELECT id, max_seats, trial_days FROM subscription_plans WHERE code = ?`,
    planCode
  );

  if (!plan) {
    throw new Error(`Invalid plan code: ${planCode}`);
  }

  const existingUser = await db.get<{ id: string }>(
    `SELECT id FROM users WHERE lower(email) = lower(?)`,
    params.adminEmail
  );
  if (existingUser) {
    throw new Error("An account with this work email already exists");
  }

  const tenantId = newId("ten");
  const slug = slugifyCompany(params.companyName);
  const trialEnds = new Date(now.getTime() + plan.trial_days * 86400 * 1000).toISOString();

  await db.run(
    `INSERT INTO tenants (
      id, slug, name, legal_name, industry, company_size, email, city, state,
      country, timezone, currency, status, plan_id, seat_limit, trial_ends_at,
      setup_step, setup_completed, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'India', 'Asia/Kolkata', 'INR', 'TRIAL', ?, ?, ?, 1, 0, ?)`,
    tenantId,
    slug,
    params.companyName,
    params.legalName ?? params.companyName,
    params.industry ?? "Technology",
    params.companySize ?? "1-50",
    params.adminEmail.toLowerCase(),
    params.city ?? "Bengaluru",
    params.state ?? "Karnataka",
    plan.id,
    plan.max_seats,
    trialEnds,
    nowIso
  );

  await db.run(
    `INSERT INTO subscriptions (
      id, tenant_id, plan_id, status, billing_cycle, current_period_start, current_period_end, amount_inr, updated_at
    ) VALUES (?, ?, ?, 'TRIALING', 'MONTHLY', ?, ?, 0, ?)`,
    newId("sub"),
    tenantId,
    plan.id,
    nowIso,
    trialEnds,
    nowIso
  );

  const deptDefs = [
    ["Engineering", "ENG"],
    ["Product Design", "DES"],
    ["Operations", "OPS"],
    ["HR & Admin", "HRA"],
  ];
  const deptIds: Record<string, string> = {};
  for (const [name, code] of deptDefs) {
    const id = newId("dep");
    deptIds[name] = id;
    await db.run(
      `INSERT INTO departments (id, tenant_id, name, code, created_at) VALUES (?, ?, ?, ?, ?)`,
      id,
      tenantId,
      name,
      code,
      nowIso
    );
  }

  const desigId = newId("dsg");
  await db.run(
    `INSERT INTO designations (id, tenant_id, title, level, created_at) VALUES (?, ?, ?, 5, ?)`,
    desigId,
    tenantId,
    "HR Admin",
    nowIso
  );

  const locId = newId("loc");
  await db.run(
    `INSERT INTO work_locations (id, tenant_id, name, city, state, country, created_at) VALUES (?, ?, ?, ?, ?, 'India', ?)`,
    locId,
    tenantId,
    `${params.city ?? "Bengaluru"} HQ`,
    params.city ?? "Bengaluru",
    params.state ?? "Karnataka",
    nowIso
  );

  const shiftId = newId("shf");
  await db.run(
    `INSERT INTO shifts (id, tenant_id, name, start_time, end_time, grace_minutes, break_minutes, is_default, created_at)
     VALUES (?, ?, 'General Shift', '11:00', '20:00', 15, 60, 1, ?)`,
    shiftId,
    tenantId,
    nowIso
  );

  const leaveTypes = [
    ["CL", "Casual Leave", 12, 0, 1, "lavender"],
    ["SL", "Sick Leave", 6, 0, 1, "orange"],
    ["EL", "Earned Leave", 18, 12, 1, "pink"],
    ["LOP", "Unpaid Leave", 0, 0, 0, "slate"],
  ] as const;

  const leaveTypeIds: string[] = [];
  for (const [code, name, quota, cf, paid, color] of leaveTypes) {
    const ltId = newId("lt");
    leaveTypeIds.push(ltId);
    await db.run(
      `INSERT INTO leave_types (id, tenant_id, code, name, annual_quota, carry_forward_max, paid, color_token, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ltId,
      tenantId,
      code,
      name,
      quota,
      cf,
      paid,
      color,
      nowIso
    );
  }

  const holidays = [
    ["Republic Day", "2026-01-26", "National", 1],
    ["Independence Day", "2026-08-15", "National", 1],
    ["Gandhi Jayanti", "2026-10-02", "National", 1],
    ["Christmas Day", "2026-12-25", "Mandatory", 1],
  ] as const;
  for (const [name, hDate, hType, mand] of holidays) {
    await db.run(
      `INSERT INTO holidays (id, tenant_id, name, holiday_date, holiday_type, is_mandatory, location_scope, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'All Locations', ?)`,
      newId("hol"),
      tenantId,
      name,
      hDate,
      hType,
      mand,
      nowIso
    );
  }

  const userId = newId("usr");
  const empId = newId("emp");
  await db.run(
    `INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, 'HR_ADMIN', 1, ?)`,
    userId,
    tenantId,
    params.adminEmail.toLowerCase(),
    params.adminName,
    hashPassword(params.adminPassword),
    nowIso
  );

  await db.run(
    `INSERT INTO employees (
      id, tenant_id, user_id, employee_code, full_name, work_email,
      department_id, designation_id, work_location_id, shift_id,
      joining_date, employment_type, lifecycle_status, is_active, created_at
    ) VALUES (?, ?, ?, 'EMP-001', ?, ?, ?, ?, ?, ?, ?, 'Full-Time', 'Active', 1, ?)`,
    empId,
    tenantId,
    userId,
    params.adminName,
    params.adminEmail.toLowerCase(),
    deptIds["HR & Admin"],
    desigId,
    locId,
    shiftId,
    nowIso.slice(0, 10),
    nowIso
  );

  const year = now.getUTCFullYear();
  for (let idx = 0; idx < leaveTypes.length; idx++) {
    const quota = leaveTypes[idx][2];
    await db.run(
      `INSERT INTO leave_balances (id, tenant_id, employee_id, leave_type_id, year, allocated, used, pending)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0)`,
      newId("lb"),
      tenantId,
      empId,
      leaveTypeIds[idx],
      year,
      quota
    );
  }

  await writeAuditLog({
    tenantId,
    actorUserId: userId,
    actorRole: "HR_ADMIN",
    action: "TENANT_PROVISIONED",
    entityType: "tenant",
    entityId: tenantId,
    after: { companyName: params.companyName, planCode, slug },
  });

  return { tenantId, slug, userId, employeeId: empId, trialEnds };
}

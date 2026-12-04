import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { clearRateLimitsForTests } from "@/lib/security/rate-limit";

// Mock next/headers cookies() so route handlers work directly in Vitest
let mockCookieStore = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const val = mockCookieStore.get(name);
      return val !== undefined ? { name, value: val } : undefined;
    },
  }),
}));

import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as employeesGet, POST as employeesPost } from "@/app/api/app/employees/route";
import { GET as employeeDetailGet } from "@/app/api/app/employees/[id]/route";
import { POST as employeesImportPost } from "@/app/api/app/employees/import/route";
import { POST as punchPost } from "@/app/api/app/attendance/punch/route";
import { POST as leavePost } from "@/app/api/app/leave/route";
import { PATCH as leavePatch } from "@/app/api/app/leave/[id]/route";
import { POST as payrollRunPost } from "@/app/api/app/payroll/run/route";
import { PATCH as payrollPatch } from "@/app/api/app/payroll/[runId]/route";
import { GET as payslipGet } from "@/app/api/app/payroll/payslip/[entryId]/route";
import { GET as complianceGet } from "@/app/api/app/compliance/route";
import { GET as vaultDownloadGet } from "@/app/api/documents/[id]/download/route";
import { POST as signupPost } from "@/app/api/public/signup/route";
import { POST as leadsPost } from "@/app/api/public/leads/route";
import { GET as platformOverviewGet } from "@/app/api/platform/overview/route";
import { POST as platformManagePost } from "@/app/api/platform/manage/route";
import { PATCH as settingsPatch } from "@/app/api/app/settings/route";
import { POST as dsrCreatePost } from "@/app/api/app/dpdp/requests/route";
import { POST as dsrFulfillPost } from "@/app/api/app/dpdp/requests/[id]/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "deplorix-e2e-"));

function makeReq(
  url: string,
  method = "GET",
  body?: unknown,
  extraHeaders?: Record<string, string>
) {
  const headers: Record<string, string> = {
    host: "localhost:3000",
    ...extraHeaders,
  };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function loginAs(email: string, password = "DeploriX@2026") {
  mockCookieStore.clear();
  const res = await loginPost(makeReq("/api/auth/login", "POST", { email, password }));
  expect(res.status).toBe(200);
  const cookie = res.cookies.get("deplorix_session")?.value;
  expect(cookie).toBeTruthy();
  mockCookieStore.set("deplorix_session", cookie!);
  return res;
}

beforeEach(() => {
  closeDb();
  clearRateLimitsForTests();
  mockCookieStore = new Map();
  const dbPath = path.join(tmpRoot, `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.DEPLORIX_DB_PATH = dbPath;
  process.env.DEPLORIX_VAULT_DIR = path.join(tmpRoot, "vault");
  getDb();
  ensureSeeded();
});

afterAll(() => {
  closeDb();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("Security: Multi-Tenant Isolation, RBAC, CSRF, Rate Limiting & Vault", () => {
  it("prevents cross-tenant access (Tenant 2 cannot read Tenant 1 employees, payslips, or documents)", async () => {
    await loginAs("admin@acmelabs.in");

    const dirRes = await employeesGet(makeReq("/api/app/employees"));
    expect(dirRes.status).toBe(200);
    const dirJson = (await dirRes.json()) as { totalCount: number; employees: Array<{ workEmail: string }> };
    expect(dirJson.totalCount).toBe(2);
    expect(dirJson.employees.some((e) => e.workEmail === "kiran@deplorix.io")).toBe(false);

    // IDOR attempt on Tenant 1 employee emp_004
    const idorEmp = await employeeDetailGet(makeReq("/api/app/employees/emp_004"), {
      params: Promise.resolve({ id: "emp_004" }),
    });
    expect(idorEmp.status).toBe(404);

    // IDOR attempt on Tenant 1 payslip
    const db = getDb();
    const kiranEntry = db
      .prepare(`SELECT id FROM payroll_entries WHERE tenant_id = 'ten_deplorix' AND employee_id = 'emp_004' LIMIT 1`)
      .get() as { id: string };
    const idorSlip = await payslipGet(makeReq(`/api/app/payroll/payslip/${kiranEntry.id}`), {
      params: Promise.resolve({ entryId: kiranEntry.id }),
    });
    expect(idorSlip.status).toBe(404);
  });

  it("enforces field-level RBAC and action permissions for regular employees", async () => {
    await loginAs("kiran@deplorix.io");

    // Directory hides other employees' salary, bank, and PAN
    const dirRes = await employeesGet(makeReq("/api/app/employees"));
    const dirJson = (await dirRes.json()) as {
      employees: Array<{ id: string; salary: unknown; bank: unknown; statutory: unknown }>;
    };
    const ananya = dirJson.employees.find((e) => e.id === "emp_007");
    expect(ananya).toBeTruthy();
    expect(ananya?.salary).toBeNull();
    expect(ananya?.bank).toBeNull();
    expect(ananya?.statutory).toBeNull();

    // Kiran CAN see his own salary
    const kiran = dirJson.employees.find((e) => e.id === "emp_004");
    expect(kiran?.salary).not.toBeNull();

    // Kiran CANNOT view Ananya's payslip
    const db = getDb();
    const ananyaEntry = db
      .prepare(`SELECT id FROM payroll_entries WHERE tenant_id = 'ten_deplorix' AND employee_id = 'emp_007' LIMIT 1`)
      .get() as { id: string };
    const forbiddenSlip = await payslipGet(makeReq(`/api/app/payroll/payslip/${ananyaEntry.id}`), {
      params: Promise.resolve({ entryId: ananyaEntry.id }),
    });
    expect(forbiddenSlip.status).toBe(403);

    // Kiran CANNOT create employees, run payroll, or access platform console
    const addRes = await employeesPost(
      makeReq("/api/app/employees", "POST", {
        fullName: "Hacker",
        workEmail: "h@deplorix.io",
        joiningDate: "2026-12-04",
      })
    );
    expect(addRes.status).toBe(403);

    const runRes = await payrollRunPost(makeReq("/api/app/payroll/run", "POST", { periodMonth: "2026-12" }));
    expect(runRes.status).toBe(403);

    const platRes = await platformOverviewGet();
    expect(platRes.status).toBe(403);
  });

  it("blocks platform owner from tenant PII unless customer Super Admin approves support session", async () => {
    await loginAs("owner@deplorix.io");

    const platRes = await platformOverviewGet();
    expect(platRes.status).toBe(200);

    // Platform owner CANNOT read tenant employee directory directly
    const directTenantAccess = await employeesGet(makeReq("/api/app/employees"));
    expect(directTenantAccess.status).toBe(403);

    // Request impersonation
    const reqImp = await platformManagePost(
      makeReq("/api/platform/manage", "POST", {
        action: "REQUEST_IMPERSONATION",
        tenantId: "ten_deplorix",
        reason: "Diagnose payroll rounding question",
      })
    );
    expect(reqImp.status).toBe(201);
    const { id: impId } = (await reqImp.json()) as { id: string };

    // Entering before approval MUST fail with 403
    const enterEarly = await platformManagePost(
      makeReq("/api/platform/manage", "POST", {
        action: "ENTER_IMPERSONATION",
        impersonationId: impId,
      })
    );
    expect(enterEarly.status).toBe(403);

    // Tenant Super Admin approves the support request
    await loginAs("vikram@deplorix.io");
    const approveRes = await settingsPatch(
      makeReq("/api/app/settings", "PATCH", {
        action: "DECIDE_IMPERSONATION",
        impersonationId: impId,
        decision: "APPROVED",
      })
    );
    expect(approveRes.status).toBe(200);

    // Now Platform Owner can enter scoped impersonation session
    await loginAs("owner@deplorix.io");
    const enterOk = await platformManagePost(
      makeReq("/api/platform/manage", "POST", {
        action: "ENTER_IMPERSONATION",
        impersonationId: impId,
      })
    );
    expect(enterOk.status).toBe(200);
    const impCookie = enterOk.cookies.get("deplorix_session")?.value;
    mockCookieStore.set("deplorix_session", impCookie!);

    const scopedAccess = await employeesGet(makeReq("/api/app/employees"));
    expect(scopedAccess.status).toBe(200);
  });

  it("blocks CSRF cross-origin mutations, enforces rate limits, and revokes sessions on logout", async () => {
    const csrfRes = await loginPost(
      makeReq(
        "/api/auth/login",
        "POST",
        { email: "kiran@deplorix.io", password: "DeploriX@2026" },
        { origin: "https://evil-attacker.example" }
      )
    );
    expect(csrfRes.status).toBe(403);

    // Rate limit brute-force protection
    for (let i = 0; i < 10; i++) {
      const r = await loginPost(
        makeReq("/api/auth/login", "POST", { email: "kiran@deplorix.io", password: "WrongPassword!" })
      );
      expect(r.status).toBe(401);
    }
    const blocked = await loginPost(
      makeReq("/api/auth/login", "POST", { email: "kiran@deplorix.io", password: "DeploriX@2026" })
    );
    expect(blocked.status).toBe(429);

    // Logout revokes session token
    await loginAs("priya@deplorix.io");
    const outRes = await logoutPost(makeReq("/api/auth/logout", "POST"));
    expect(outRes.status).toBe(200);
    const afterLogout = await employeesGet(makeReq("/api/app/employees"));
    expect(afterLogout.status).toBe(401);
  });

  it("binds private vault signed download URLs to the requesting user and tenant", async () => {
    await loginAs("priya@deplorix.io");
    const compRes = await complianceGet();
    const compJson = (await compRes.json()) as {
      documents: Array<{ id: string; downloadUrl: string }>;
    };
    const doc = compJson.documents[0];
    expect(doc).toBeTruthy();

    // Valid download as Priya succeeds
    const dlOk = await vaultDownloadGet(makeReq(doc.downloadUrl), {
      params: Promise.resolve({ id: doc.id }),
    });
    expect(dlOk.status).toBe(200);

    // Replaying Priya's signed URL under Kiran's session MUST fail with 403
    await loginAs("kiran@deplorix.io");
    const dlReplay = await vaultDownloadGet(makeReq(doc.downloadUrl), {
      params: Promise.resolve({ id: doc.id }),
    });
    expect(dlReplay.status).toBe(403);
  });
});

describe("End-to-End Business Flows (Signup -> CSV -> Attendance -> Leave -> Payroll -> DPDP)", () => {
  it("runs complete tenant lifecycle and DPDP data export & erasure", async () => {
    // 1. Public marketing lead capture
    const leadRes = await leadsPost(
      makeReq("/api/public/leads", "POST", {
        name: "Aravind Raj",
        email: "aravind@novacorp.in",
        company: "NovaCorp India",
        companySize: "51-200",
        source: "pricing-page",
      })
    );
    expect(leadRes.status).toBe(201);

    // 2. Self-serve tenant trial signup
    const signRes = await signupPost(
      makeReq("/api/public/signup", "POST", {
        companyName: "NovaCorp India",
        adminName: "Aravind Raj",
        adminEmail: "aravind@novacorp.in",
        adminPassword: "NovaPassword#2026",
        planCode: "GROWTH",
      })
    );
    expect(signRes.status).toBe(201);
    const signCookie = signRes.cookies.get("deplorix_session")?.value;
    mockCookieStore.set("deplorix_session", signCookie!);

    // 3. CSV Bulk Import dry-run catches bad row, then commits valid CSV
    const badCsv = await employeesImportPost(
      makeReq("/api/app/employees/import", "POST", {
        csvText: "fullName,workEmail,department,designation,joiningDate,annualCtcInr\nA,bad-email,Eng,Dev,bad-date,100",
        dryRun: true,
      })
    );
    const badJson = (await badCsv.json()) as { errorCount: number };
    expect(badJson.errorCount).toBe(1);

    const goodCsv = await employeesImportPost(
      makeReq("/api/app/employees/import", "POST", {
        csvText:
          "fullName,workEmail,department,designation,joiningDate,annualCtcInr\nSonia Mehta,sonia@novacorp.in,Engineering,Engineer,2026-12-01,1200000",
        dryRun: false,
      })
    );
    expect(goodCsv.status).toBe(201);

    // 4. Super Admin punches attendance & applies leave
    const punchRes = await punchPost(
      makeReq("/api/app/attendance/punch", "POST", {
        eventType: "CHECK_IN",
        idempotencyKey: "nova-ci-1",
      })
    );
    expect(punchRes.status).toBe(200);

    const db = getDb();
    const clType = db
      .prepare(`SELECT id FROM leave_types WHERE code = 'CL' AND tenant_id = (SELECT id FROM tenants WHERE name = 'NovaCorp India')`)
      .get() as { id: string };

    const leaveRes = await leavePost(
      makeReq("/api/app/leave", "POST", {
        leaveTypeId: clType.id,
        startDate: "2026-12-22",
        endDate: "2026-12-23",
        reason: "Year-end vacation",
      })
    );
    expect(leaveRes.status).toBe(201);
    const { id: leaveId } = (await leaveRes.json()) as { id: string };

    const approveLeave = await leavePatch(
      makeReq(`/api/app/leave/${leaveId}`, "PATCH", { decision: "APPROVED" }),
      { params: Promise.resolve({ id: leaveId }) }
    );
    expect(approveLeave.status).toBe(200);

    // 5. Run, approve, and lock December 2026 payroll, then verify locked adjustment is blocked
    const prun = await payrollRunPost(makeReq("/api/app/payroll/run", "POST", { periodMonth: "2026-12" }));
    expect(prun.status).toBe(201);
    const { runId } = (await prun.json()) as { runId: string };

    await payrollPatch(
      makeReq(`/api/app/payroll/${runId}`, "PATCH", { action: "TRANSITION", targetStatus: "APPROVED" }),
      { params: Promise.resolve({ runId }) }
    );
    await payrollPatch(
      makeReq(`/api/app/payroll/${runId}`, "PATCH", { action: "TRANSITION", targetStatus: "LOCKED" }),
      { params: Promise.resolve({ runId }) }
    );

    const entry = db
      .prepare(`SELECT id FROM payroll_entries WHERE payroll_run_id = ? LIMIT 1`)
      .get(runId) as { id: string };
    const blockedAdj = await payrollPatch(
      makeReq(`/api/app/payroll/${runId}`, "PATCH", {
        action: "ADJUST_ENTRY",
        entryId: entry.id,
        bonusInr: 5000,
        note: "Should fail because locked",
      }),
      { params: Promise.resolve({ runId }) }
    );
    expect(blockedAdj.status).toBe(409);

    // 6. DPDP Data Export & Erasure for Sonia Mehta
    const sonia = db
      .prepare(`SELECT id FROM employees WHERE work_email = 'sonia@novacorp.in'`)
      .get() as { id: string };
    const expReq = await dsrCreatePost(
      makeReq("/api/app/dpdp/requests", "POST", { requestType: "EXPORT", employeeId: sonia.id })
    );
    const { id: expId } = (await expReq.json()) as { id: string };
    const expDone = await dsrFulfillPost(makeReq(`/api/app/dpdp/requests/${expId}`, "POST"), {
      params: Promise.resolve({ id: expId }),
    });
    expect(expDone.status).toBe(200);
    const expJson = (await expDone.json()) as { exportBundle: { employee: { workEmail: string } } };
    expect(expJson.exportBundle.employee.workEmail).toBe("sonia@novacorp.in");

    const eraReq = await dsrCreatePost(
      makeReq("/api/app/dpdp/requests", "POST", { requestType: "ERASURE", employeeId: sonia.id })
    );
    const { id: eraId } = (await eraReq.json()) as { id: string };
    const eraDone = await dsrFulfillPost(makeReq(`/api/app/dpdp/requests/${eraId}`, "POST"), {
      params: Promise.resolve({ id: eraId }),
    });
    expect(eraDone.status).toBe(200);

    const erasedRow = db
      .prepare(`SELECT full_name, is_active FROM employees WHERE id = ?`)
      .get(sonia.id) as { full_name: string; is_active: number };
    expect(erasedRow.full_name.startsWith("ERASED-")).toBe(true);
    expect(erasedRow.is_active).toBe(0);
  });
});

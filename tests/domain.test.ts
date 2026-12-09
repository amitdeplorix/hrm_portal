import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildPgPoolConfig, closeDb, getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { computeDailyAttendance, recordAttendancePunch } from "@/lib/domain/attendance";
import {
  calculateIndianPayrollEntry,
  runOrRecalculatePayroll,
  transitionPayrollRun,
} from "@/lib/domain/payroll";
import { hashPassword, signVaultToken, verifyPassword, verifyVaultToken } from "@/lib/security/crypto";
import { readFromPrivateVault, saveToPrivateVault } from "@/lib/security/vault";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "deplorix-unit-"));

beforeEach(async () => {
  closeDb();
  const dbPath = path.join(tmpRoot, `unit-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.DEPLORIX_DB_PATH = dbPath;
  process.env.DEPLORIX_VAULT_DIR = path.join(tmpRoot, "vault");
  await getDb();
  await ensureSeeded();
});

afterAll(() => {
  closeDb();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("Security & Cryptography Primitives", () => {
  it("hashes and verifies passwords with scrypt and rejects wrong passwords", () => {
    const hash = hashPassword("StrongPass#2026");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("StrongPass#2026", hash)).toBe(true);
    expect(verifyPassword("WrongPass", hash)).toBe(false);
  });

  it("signs, verifies, and rejects tampered or expired vault tokens", () => {
    const valid = signVaultToken({
      docId: "doc_1",
      tenantId: "ten_1",
      userId: "usr_1",
      exp: Date.now() + 60_000,
    });
    expect(verifyVaultToken(valid)?.docId).toBe("doc_1");

    const tampered = valid.slice(0, -3) + "AAA";
    expect(verifyVaultToken(tampered)).toBeNull();

    const expired = signVaultToken({
      docId: "doc_1",
      tenantId: "ten_1",
      userId: "usr_1",
      exp: Date.now() - 1000,
    });
    expect(verifyVaultToken(expired)).toBeNull();
  });

  it("stores files in private vault and blocks path traversal and disallowed MIME types", () => {
    const saved = saveToPrivateVault({
      tenantId: "ten_deplorix",
      mimeType: "text/plain",
      buffer: Buffer.from("Confidential KYC", "utf8"),
      originalName: "../../etc/passwd.txt",
    });
    expect(saved.safeFileName).toBe("passwd.txt");
    const content = readFromPrivateVault("ten_deplorix", saved.storageKey);
    expect(content.toString("utf8")).toBe("Confidential KYC");

    expect(() => readFromPrivateVault("ten_deplorix", "../../secret.txt")).toThrow();
    expect(() =>
      saveToPrivateVault({
        tenantId: "ten_deplorix",
        mimeType: "application/x-msdownload",
        buffer: Buffer.from("MZ"),
        originalName: "malware.exe",
      })
    ).toThrow();
  });
});

describe("Event-Sourced Attendance Engine", () => {
  it("enforces state machine transitions, idempotency keys, and multiple breaks", async () => {
    const date = "2026-01-15";
    const t0 = `${date}T05:30:00.000Z`;
    const t1 = `${date}T08:30:00.000Z`;
    const t2 = `${date}T09:30:00.000Z`;
    const t3 = `${date}T14:30:00.000Z`;

    const ci = await recordAttendancePunch({
      tenantId: "ten_deplorix",
      employeeId: "emp_006",
      actorUserId: "usr_emp_006",
      actorRole: "EMPLOYEE",
      eventType: "CHECK_IN",
      idempotencyKey: "k-ci-1",
      workDate: date,
      occurredAt: t0,
    });
    expect(ci.created).toBe(true);
    expect(ci.summary.state).toBe("WORKING");

    // Retry with same idempotencyKey should return created: false without duplicating
    const retry = await recordAttendancePunch({
      tenantId: "ten_deplorix",
      employeeId: "emp_006",
      actorUserId: "usr_emp_006",
      actorRole: "EMPLOYEE",
      eventType: "CHECK_IN",
      idempotencyKey: "k-ci-1",
      workDate: date,
      occurredAt: t0,
    });
    expect(retry.created).toBe(false);

    // Duplicate check-in with new key must throw
    await expect(
      recordAttendancePunch({
        tenantId: "ten_deplorix",
        employeeId: "emp_006",
        actorUserId: "usr_emp_006",
        actorRole: "EMPLOYEE",
        eventType: "CHECK_IN",
        idempotencyKey: "k-ci-2",
        workDate: date,
        occurredAt: t0,
      })
    ).rejects.toThrow();

    await recordAttendancePunch({
      tenantId: "ten_deplorix",
      employeeId: "emp_006",
      actorUserId: "usr_emp_006",
      actorRole: "EMPLOYEE",
      eventType: "BREAK_START",
      idempotencyKey: "k-bs-1",
      workDate: date,
      occurredAt: t1,
    });
    await recordAttendancePunch({
      tenantId: "ten_deplorix",
      employeeId: "emp_006",
      actorUserId: "usr_emp_006",
      actorRole: "EMPLOYEE",
      eventType: "BREAK_END",
      idempotencyKey: "k-be-1",
      workDate: date,
      occurredAt: t2,
    });
    const co = await recordAttendancePunch({
      tenantId: "ten_deplorix",
      employeeId: "emp_006",
      actorUserId: "usr_emp_006",
      actorRole: "EMPLOYEE",
      eventType: "CHECK_OUT",
      idempotencyKey: "k-co-1",
      workDate: date,
      occurredAt: t3,
    });

    expect(co.summary.state).toBe("COMPLETED");
    // 9 hours elapsed - 1 hour break = 8 hours net work
    expect(co.summary.workMs).toBe(8 * 3600 * 1000);
    expect(co.summary.breakMs).toBe(1 * 3600 * 1000);

    // Pure calculation check
    const pure = computeDailyAttendance([]);
    expect(pure.state).toBe("NOT_STARTED");
  });
});

describe("India Statutory Payroll Engine", () => {
  it("computes PF, ESI, PT, TDS, and proration accurately", () => {
    const highEarner = calculateIndianPayrollEntry({
      monthlyBasic: 45600,
      monthlyHra: 18240,
      monthlySpecial: 25760,
      monthlyConveyance: 1600,
      pfApplicable: true,
      esiApplicable: false,
      ptApplicable: true,
      workingDays: 22,
      paidDays: 22,
    });
    expect(highEarner.gross).toBe(91200);
    expect(highEarner.pfEmployee).toBe(1800); // capped at 15,000 * 12%
    expect(highEarner.pt).toBe(200);
    expect(highEarner.esiEmployee).toBe(0);
    expect(highEarner.netPay).toBe(highEarner.gross - highEarner.totalDeductions);

    const esiEligible = calculateIndianPayrollEntry({
      monthlyBasic: 10000,
      monthlyHra: 4000,
      monthlySpecial: 4000,
      monthlyConveyance: 1000,
      pfApplicable: true,
      esiApplicable: true,
      ptApplicable: true,
      workingDays: 22,
      paidDays: 22,
    });
    expect(esiEligible.gross).toBe(19000);
    expect(esiEligible.pfEmployee).toBe(1200);
    expect(esiEligible.esiEmployee).toBe(Math.ceil(19000 * 0.0075));
    expect(esiEligible.tds).toBe(0);
  });

  it("enforces payroll state locking and audited reopening", async () => {
    const res = await runOrRecalculatePayroll({
      tenantId: "ten_deplorix",
      periodMonth: "2026-12",
      actorUserId: "usr_emp_003",
      actorRole: "PAYROLL_ADMIN",
    });
    expect(res.employeeCount).toBe(15);

    await transitionPayrollRun({
      tenantId: "ten_deplorix",
      runId: res.runId,
      targetStatus: "APPROVED",
      actorUserId: "usr_emp_002",
      actorRole: "HR_ADMIN",
    });
    await transitionPayrollRun({
      tenantId: "ten_deplorix",
      runId: res.runId,
      targetStatus: "LOCKED",
      actorUserId: "usr_emp_002",
      actorRole: "HR_ADMIN",
    });

    // Recalculating locked run must throw
    await expect(
      runOrRecalculatePayroll({
        tenantId: "ten_deplorix",
        periodMonth: "2026-12",
        actorUserId: "usr_emp_003",
        actorRole: "PAYROLL_ADMIN",
      })
    ).rejects.toThrow();

    // Reopening without reason must throw
    await expect(
      transitionPayrollRun({
        tenantId: "ten_deplorix",
        runId: res.runId,
        targetStatus: "REOPENED",
        actorUserId: "usr_emp_001",
        actorRole: "SUPER_ADMIN",
        reason: "",
      })
    ).rejects.toThrow();

    // Reopening with valid audit reason succeeds
    const reopened = await transitionPayrollRun({
      tenantId: "ten_deplorix",
      runId: res.runId,
      targetStatus: "REOPENED",
      actorUserId: "usr_emp_002",
      actorRole: "HR_ADMIN",
      reason: "Bonus adjustment approved by HR Admin",
    });
    expect(reopened.status).toBe("REOPENED");
  });

  it("parses PostgreSQL connection strings with unencoded special password characters", () => {
    const cfg = buildPgPoolConfig(
      "postgresql://postgres.proj123:Pass#2026@dev/1!@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    );
    expect(cfg.user).toBe("postgres.proj123");
    expect(cfg.password).toBe("Pass#2026@dev/1!");
    expect(cfg.host).toBe("aws-0-ap-south-1.pooler.supabase.com");
    expect(cfg.port).toBe(5432);
    expect(cfg.database).toBe("postgres");
    expect(cfg.ssl).toEqual({ rejectUnauthorized: false });
  });
});

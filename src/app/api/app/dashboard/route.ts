import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import {
  AttendanceEventRow,
  computeDailyAttendance,
  formatDurationMs,
  formatIstTime,
  getTodayIstDate,
} from "@/lib/domain/attendance";

export async function GET() {
  ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const db = getDb();
  const todayIst = getTodayIstDate();

  // Employee self attendance & dashboard cards
  let selfAttendance = null;
  let leaveBalances: Array<{
    code: string;
    name: string;
    colorToken: string;
    allocated: number;
    used: number;
    available: number;
  }> = [];
  let pendingPolicies: Array<{ id: string; title: string; dueDate: string; isMandatory: boolean }> = [];
  let latestPayslip: {
    entryId: string;
    periodMonth: string;
    netPayInr: number;
    paymentStatus: string;
  } | null = null;
  let pendingAssets: Array<{
    id: string;
    assetCode: string;
    name: string;
    category: string;
    dueDate: string;
    handoverStatus: string;
  }> = [];

  if (session.employeeId) {
    const empRow = db
      .prepare(
        `SELECT e.employee_code, e.full_name, s.name AS shift_name, s.start_time, s.end_time, s.grace_minutes
         FROM employees e
         LEFT JOIN shifts s ON s.id = e.shift_id
         WHERE e.id = ? AND e.tenant_id = ?`
      )
      .get(session.employeeId, session.tenantId) as
      | {
          employee_code: string;
          full_name: string;
          shift_name: string | null;
          start_time: string | null;
          end_time: string | null;
          grace_minutes: number | null;
        }
      | undefined;

    const todayEvents = db
      .prepare(
        `SELECT * FROM attendance_events
         WHERE tenant_id = ? AND employee_id = ? AND work_date = ?
         ORDER BY occurred_at ASC`
      )
      .all(session.tenantId, session.employeeId, todayIst) as unknown as AttendanceEventRow[];

    const computed = computeDailyAttendance(
      todayEvents,
      Date.now(),
      empRow?.start_time ?? "11:00",
      empRow?.grace_minutes ?? 15
    );

    selfAttendance = {
      employeeCode: empRow?.employee_code ?? session.employeeCode ?? "",
      fullName: empRow?.full_name ?? session.fullName,
      shiftName: empRow?.shift_name ?? "General Shift",
      shiftStart: empRow?.start_time ?? "11:00",
      shiftEnd: empRow?.end_time ?? "20:00",
      workDate: todayIst,
      state: computed.state,
      firstCheckInDisplay: computed.firstCheckIn ? formatIstTime(computed.firstCheckIn) : "—",
      workMs: computed.workMs,
      breakMs: computed.breakMs,
      breakDisplay: formatDurationMs(computed.breakMs),
      activeWorkSegmentStartMs: computed.activeWorkSegmentStartMs,
      baseCompletedWorkMs: computed.baseCompletedWorkMs,
      timeline: computed.timeline,
    };

    const balances = db
      .prepare(
        `SELECT lt.code, lt.name, lt.color_token, lb.allocated, lb.used
         FROM leave_balances lb
         JOIN leave_types lt ON lt.id = lb.leave_type_id
         WHERE lb.tenant_id = ? AND lb.employee_id = ? AND lb.year = 2026 AND lt.paid = 1
         ORDER BY lt.code ASC`
      )
      .all(session.tenantId, session.employeeId) as Array<{
      code: string;
      name: string;
      color_token: string;
      allocated: number;
      used: number;
    }>;

    leaveBalances = balances.map((b) => ({
      code: b.code,
      name: b.name,
      colorToken: b.color_token,
      allocated: b.allocated,
      used: b.used,
      available: Math.max(0, b.allocated - b.used),
    }));

    const pols = db
      .prepare(
        `SELECT p.id, p.title, p.due_date, p.is_mandatory,
           (SELECT COUNT(*) FROM policy_acknowledgements pa WHERE pa.policy_id = p.id AND pa.employee_id = ?) AS ack_cnt
         FROM policies p
         WHERE p.tenant_id = ?
         ORDER BY p.published_at DESC`
      )
      .all(session.employeeId, session.tenantId) as Array<{
      id: string;
      title: string;
      due_date: string;
      is_mandatory: number;
      ack_cnt: number;
    }>;
    pendingPolicies = pols
      .filter((p) => p.ack_cnt === 0)
      .map((p) => ({
        id: p.id,
        title: p.title,
        dueDate: p.due_date,
        isMandatory: p.is_mandatory === 1,
      }));

    const slip = db
      .prepare(
        `SELECT pe.id AS entry_id, pr.period_month, pe.net_pay_inr, pe.payment_status
         FROM payroll_entries pe
         JOIN payroll_runs pr ON pr.id = pe.payroll_run_id
         WHERE pe.tenant_id = ? AND pe.employee_id = ? AND pr.status IN ('LOCKED', 'PAID')
         ORDER BY pr.period_month DESC LIMIT 1`
      )
      .get(session.tenantId, session.employeeId) as
      | { entry_id: string; period_month: string; net_pay_inr: number; payment_status: string }
      | undefined;

    if (slip) {
      latestPayslip = {
        entryId: slip.entry_id,
        periodMonth: slip.period_month,
        netPayInr: slip.net_pay_inr,
        paymentStatus: slip.payment_status,
      };
    }

    const assets = db
      .prepare(
        `SELECT id, asset_code, name, category, due_date, handover_status
         FROM assets
         WHERE tenant_id = ? AND assigned_employee_id = ? AND handover_status = 'PENDING_ESIGN'`
      )
      .all(session.tenantId, session.employeeId) as Array<{
      id: string;
      asset_code: string;
      name: string;
      category: string;
      due_date: string;
      handover_status: string;
    }>;
    pendingAssets = assets.map((a) => ({
      id: a.id,
      assetCode: a.asset_code,
      name: a.name,
      category: a.category,
      dueDate: a.due_date,
      handoverStatus: a.handover_status,
    }));
  }

  const holidays = db
    .prepare(
      `SELECT id, name, holiday_date, holiday_type, is_mandatory, location_scope
       FROM holidays WHERE tenant_id = ? AND holiday_date >= ? ORDER BY holiday_date ASC LIMIT 3`
    )
    .all(session.tenantId, todayIst) as Array<{
    id: string;
    name: string;
    holiday_date: string;
    holiday_type: string;
    is_mandatory: number;
    location_scope: string;
  }>;

  const notifications = db
    .prepare(
      `SELECT id, title, body, link, is_read, created_at
       FROM notifications WHERE tenant_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 6`
    )
    .all(session.tenantId, session.userId);

  const announcements = db
    .prepare(
      `SELECT id, title, body, created_at
       FROM announcements WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 3`
    )
    .all(session.tenantId);

  // HR Executive Pulse (only computed if caller has team/HR permissions)
  let hrPulse = null;
  if (
    hasPermission(session.role, "ATTENDANCE_TEAM_READ") ||
    hasPermission(session.role, "EMPLOYEE_WRITE")
  ) {
    const activeEmployees = db
      .prepare(
        `SELECT e.id, e.employee_code, e.full_name, d.name AS department_name
         FROM employees e
         LEFT JOIN departments d ON d.id = e.department_id
         WHERE e.tenant_id = ? AND e.is_active = 1
         ORDER BY e.employee_code ASC`
      )
      .all(session.tenantId) as Array<{
      id: string;
      employee_code: string;
      full_name: string;
      department_name: string | null;
    }>;

    const approvedLeavesToday = new Set(
      (
        db
          .prepare(
            `SELECT employee_id FROM leave_requests
             WHERE tenant_id = ? AND status = 'APPROVED' AND start_date <= ? AND end_date >= ?`
          )
          .all(session.tenantId, todayIst, todayIst) as Array<{ employee_id: string }>
      ).map((r) => r.employee_id)
    );

    let workingCount = 0;
    let onBreakCount = 0;
    let onLeaveCount = 0;
    const liveTeam: Array<{
      id: string;
      employeeCode: string;
      fullName: string;
      department: string;
      checkIn: string;
      work: string;
      status: "Working" | "On Break" | "On Leave" | "Completed" | "Not Checked In";
    }> = [];

    for (const emp of activeEmployees) {
      if (approvedLeavesToday.has(emp.id)) {
        onLeaveCount += 1;
        liveTeam.push({
          id: emp.id,
          employeeCode: emp.employee_code,
          fullName: emp.full_name,
          department: emp.department_name ?? "General",
          checkIn: "—",
          work: "00h 00m",
          status: "On Leave",
        });
        continue;
      }

      const evs = db
        .prepare(
          `SELECT * FROM attendance_events WHERE tenant_id = ? AND employee_id = ? AND work_date = ? ORDER BY occurred_at ASC`
        )
        .all(session.tenantId, emp.id, todayIst) as unknown as AttendanceEventRow[];
      const comp = computeDailyAttendance(evs);

      let statusLabel: "Working" | "On Break" | "Completed" | "Not Checked In" = "Not Checked In";
      if (comp.state === "WORKING") {
        workingCount += 1;
        statusLabel = "Working";
      } else if (comp.state === "ON_BREAK") {
        onBreakCount += 1;
        statusLabel = "On Break";
      } else if (comp.state === "COMPLETED") {
        statusLabel = "Completed";
      }

      liveTeam.push({
        id: emp.id,
        employeeCode: emp.employee_code,
        fullName: emp.full_name,
        department: emp.department_name ?? "General",
        checkIn: comp.firstCheckIn ? formatIstTime(comp.firstCheckIn) : "—",
        work: formatDurationMs(comp.workMs),
        status: statusLabel,
      });
    }

    const pendingLeaves = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM leave_requests WHERE tenant_id = ? AND status = 'PENDING'`).get(session.tenantId) as { cnt: number }
    ).cnt;
    const pendingExpenses = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM expense_claims WHERE tenant_id = ? AND status = 'PENDING'`).get(session.tenantId) as { cnt: number }
    ).cnt;
    const pendingCorrections = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM attendance_corrections WHERE tenant_id = ? AND status = 'PENDING'`).get(session.tenantId) as { cnt: number }
    ).cnt;
    const pendingDocs = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM documents WHERE tenant_id = ? AND verification_status = 'PENDING'`).get(session.tenantId) as { cnt: number }
    ).cnt;
    const pendingProbations = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM probation_reviews WHERE tenant_id = ? AND outcome = 'PENDING'`).get(session.tenantId) as { cnt: number }
    ).cnt;

    const latestPolicy = db
      .prepare(`SELECT id, title FROM policies WHERE tenant_id = ? ORDER BY published_at DESC LIMIT 1`)
      .get(session.tenantId) as { id: string; title: string } | undefined;

    let policyAckCount = 0;
    if (latestPolicy) {
      policyAckCount = (
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM policy_acknowledgements WHERE tenant_id = ? AND policy_id = ?`)
          .get(session.tenantId, latestPolicy.id) as { cnt: number }
      ).cnt;
    }

    const totalActive = activeEmployees.length;
    const presentCount = workingCount + onBreakCount;

    hrPulse = {
      totalActive,
      workingCount,
      onBreakCount,
      onLeaveCount,
      presentCount,
      presentPct: totalActive > 0 ? Math.round((presentCount / totalActive) * 100) : 0,
      pendingApprovals: pendingLeaves + pendingExpenses + pendingCorrections,
      policyTitle: latestPolicy?.title ?? "POSH Policy v2.1",
      policyAckCount,
      policyCompliancePct: totalActive > 0 ? Math.round((policyAckCount / totalActive) * 100) : 100,
      pendingKycDocs: pendingDocs,
      pendingProbations,
      liveTeam,
    };
  }

  return NextResponse.json({
    session: {
      fullName: session.fullName,
      role: session.role,
      tenantName: session.tenantName,
      employeeCode: session.employeeCode,
    },
    selfAttendance,
    leaveBalances,
    pendingPolicies,
    latestPayslip,
    pendingAssets,
    holidays,
    notifications,
    announcements,
    hrPulse,
  });
}

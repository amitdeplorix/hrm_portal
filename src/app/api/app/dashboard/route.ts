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
  await ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const db = await getDb();
  const todayIst = getTodayIstDate();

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
    const empRow = await db.get<{
      employee_code: string;
      full_name: string;
      shift_name: string | null;
      start_time: string | null;
      end_time: string | null;
      grace_minutes: number | null;
    }>(
      `SELECT e.employee_code, e.full_name, s.name AS shift_name, s.start_time, s.end_time, s.grace_minutes
       FROM employees e
       LEFT JOIN shifts s ON s.id = e.shift_id
       WHERE e.id = ? AND e.tenant_id = ?`,
      session.employeeId,
      session.tenantId
    );

    const todayEvents = await db.all<AttendanceEventRow>(
      `SELECT * FROM attendance_events
       WHERE tenant_id = ? AND employee_id = ? AND work_date = ?
       ORDER BY occurred_at ASC`,
      session.tenantId,
      session.employeeId,
      todayIst
    );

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

    const balances = await db.all<{
      code: string;
      name: string;
      color_token: string;
      allocated: number;
      used: number;
    }>(
      `SELECT lt.code, lt.name, lt.color_token, lb.allocated, lb.used
       FROM leave_balances lb
       JOIN leave_types lt ON lt.id = lb.leave_type_id
       WHERE lb.tenant_id = ? AND lb.employee_id = ? AND lb.year = 2026 AND lt.paid = 1
       ORDER BY lt.code ASC`,
      session.tenantId,
      session.employeeId
    );

    leaveBalances = balances.map((b) => ({
      code: b.code,
      name: b.name,
      colorToken: b.color_token,
      allocated: Number(b.allocated),
      used: Number(b.used),
      available: Math.max(0, Number(b.allocated) - Number(b.used)),
    }));

    const pols = await db.all<{
      id: string;
      title: string;
      due_date: string;
      is_mandatory: number;
      ack_cnt: number;
    }>(
      `SELECT p.id, p.title, p.due_date, p.is_mandatory,
         (SELECT COUNT(*) FROM policy_acknowledgements pa WHERE pa.policy_id = p.id AND pa.employee_id = ?) AS ack_cnt
       FROM policies p
       WHERE p.tenant_id = ?
       ORDER BY p.published_at DESC`,
      session.employeeId,
      session.tenantId
    );
    pendingPolicies = pols
      .filter((p) => Number(p.ack_cnt) === 0)
      .map((p) => ({
        id: p.id,
        title: p.title,
        dueDate: p.due_date,
        isMandatory: Number(p.is_mandatory) === 1,
      }));

    const slip = await db.get<{
      entry_id: string;
      period_month: string;
      net_pay_inr: number;
      payment_status: string;
    }>(
      `SELECT pe.id AS entry_id, pr.period_month, pe.net_pay_inr, pe.payment_status
       FROM payroll_entries pe
       JOIN payroll_runs pr ON pr.id = pe.payroll_run_id
       WHERE pe.tenant_id = ? AND pe.employee_id = ? AND pr.status IN ('LOCKED', 'PAID')
       ORDER BY pr.period_month DESC LIMIT 1`,
      session.tenantId,
      session.employeeId
    );

    if (slip) {
      latestPayslip = {
        entryId: slip.entry_id,
        periodMonth: slip.period_month,
        netPayInr: slip.net_pay_inr,
        paymentStatus: slip.payment_status,
      };
    }

    const assets = await db.all<{
      id: string;
      asset_code: string;
      name: string;
      category: string;
      due_date: string;
      handover_status: string;
    }>(
      `SELECT id, asset_code, name, category, due_date, handover_status
       FROM assets
       WHERE tenant_id = ? AND assigned_employee_id = ? AND handover_status = 'PENDING_ESIGN'`,
      session.tenantId,
      session.employeeId
    );
    pendingAssets = assets.map((a) => ({
      id: a.id,
      assetCode: a.asset_code,
      name: a.name,
      category: a.category,
      dueDate: a.due_date,
      handoverStatus: a.handover_status,
    }));
  }

  const holidays = await db.all<{
    id: string;
    name: string;
    holiday_date: string;
    holiday_type: string;
    is_mandatory: number;
    location_scope: string;
  }>(
    `SELECT id, name, holiday_date, holiday_type, is_mandatory, location_scope
     FROM holidays WHERE tenant_id = ? AND holiday_date >= ? ORDER BY holiday_date ASC LIMIT 3`,
    session.tenantId,
    todayIst
  );

  const notifications = await db.all(
    `SELECT id, title, body, link, is_read, created_at
     FROM notifications WHERE tenant_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 6`,
    session.tenantId,
    session.userId
  );

  let hrPulse = null;
  if (
    hasPermission(session.role, "ATTENDANCE_TEAM_READ") ||
    hasPermission(session.role, "EMPLOYEE_WRITE")
  ) {
    const activeEmployees = await db.all<{
      id: string;
      employee_code: string;
      full_name: string;
      department_name: string | null;
    }>(
      `SELECT e.id, e.employee_code, e.full_name, d.name AS department_name
       FROM employees e
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE e.tenant_id = ? AND e.is_active = 1
       ORDER BY e.employee_code ASC`,
      session.tenantId
    );

    const leaveRows = await db.all<{ employee_id: string }>(
      `SELECT employee_id FROM leave_requests
       WHERE tenant_id = ? AND status = 'APPROVED' AND start_date <= ? AND end_date >= ?`,
      session.tenantId,
      todayIst,
      todayIst
    );
    const approvedLeavesToday = new Set(leaveRows.map((r) => r.employee_id));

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

      const evs = await db.all<AttendanceEventRow>(
        `SELECT * FROM attendance_events WHERE tenant_id = ? AND employee_id = ? AND work_date = ? ORDER BY occurred_at ASC`,
        session.tenantId,
        emp.id,
        todayIst
      );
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

    const pendingLeaves = Number(
      (await db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM leave_requests WHERE tenant_id = ? AND status = 'PENDING'`, session.tenantId))?.cnt ?? 0
    );
    const pendingCorrections = Number(
      (await db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM attendance_corrections WHERE tenant_id = ? AND status = 'PENDING'`, session.tenantId))?.cnt ?? 0
    );
    const pendingDocs = Number(
      (await db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM documents WHERE tenant_id = ? AND verification_status = 'PENDING'`, session.tenantId))?.cnt ?? 0
    );
    const pendingProbations = Number(
      (await db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM probation_reviews WHERE tenant_id = ? AND outcome = 'PENDING'`, session.tenantId))?.cnt ?? 0
    );

    const latestPolicy = await db.get<{ id: string; title: string }>(
      `SELECT id, title FROM policies WHERE tenant_id = ? ORDER BY published_at DESC LIMIT 1`,
      session.tenantId
    );

    let policyAckCount = 0;
    if (latestPolicy) {
      policyAckCount = Number(
        (await db.get<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM policy_acknowledgements WHERE tenant_id = ? AND policy_id = ?`,
          session.tenantId,
          latestPolicy.id
        ))?.cnt ?? 0
      );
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
      pendingApprovals: pendingLeaves + pendingCorrections,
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
    hrPulse,
  });
}

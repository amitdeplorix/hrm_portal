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
  const auth = await requireTenantSession("ATTENDANCE_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  if (!session.employeeId) {
    return NextResponse.json({ error: "Employee profile not linked to user" }, { status: 400 });
  }

  const db = getDb();
  const todayIst = getTodayIstDate();
  const monthPrefix = todayIst.slice(0, 7);

  const shift = db
    .prepare(
      `SELECT s.name, s.start_time, s.end_time, s.grace_minutes
       FROM employees e
       LEFT JOIN shifts s ON s.id = e.shift_id
       WHERE e.id = ? AND e.tenant_id = ?`
    )
    .get(session.employeeId, session.tenantId) as
    | { name: string; start_time: string; end_time: string; grace_minutes: number }
    | undefined;

  const allMonthEvents = db
    .prepare(
      `SELECT * FROM attendance_events
       WHERE tenant_id = ? AND employee_id = ? AND substr(work_date, 1, 7) = ?
       ORDER BY work_date DESC, occurred_at ASC`
    )
    .all(session.tenantId, session.employeeId, monthPrefix) as unknown as AttendanceEventRow[];

  const byDate = new Map<string, AttendanceEventRow[]>();
  for (const ev of allMonthEvents) {
    const arr = byDate.get(ev.work_date) ?? [];
    arr.push(ev);
    byDate.set(ev.work_date, arr);
  }

  const todayEvents = byDate.get(todayIst) ?? [];
  const todayComputed = computeDailyAttendance(
    todayEvents,
    Date.now(),
    shift?.start_time ?? "11:00",
    shift?.grace_minutes ?? 15
  );

  let totalMonthWorkMs = 0;
  let totalMonthBreakMs = 0;
  let totalBreaksCount = 0;
  let completedDays = 0;
  let lateDays = 0;

  const dailyLogs: Array<{
    workDate: string;
    checkIn: string;
    breaks: string;
    netWork: string;
    checkOut: string;
    status: string;
  }> = [];

  for (const [date, evs] of Array.from(byDate.entries()).sort((a, b) => b[0].localeCompare(a[0]))) {
    const comp = computeDailyAttendance(
      evs,
      date === todayIst ? Date.now() : Date.parse(evs[evs.length - 1].occurred_at),
      shift?.start_time ?? "11:00",
      shift?.grace_minutes ?? 15
    );
    totalMonthWorkMs += comp.workMs;
    totalMonthBreakMs += comp.breakMs;
    totalBreaksCount += comp.breakCount;
    if (comp.firstCheckIn) completedDays += 1;
    if (comp.isLate) lateDays += 1;

    if (date !== todayIst || comp.state === "COMPLETED") {
      dailyLogs.push({
        workDate: date,
        checkIn: comp.firstCheckIn ? formatIstTime(comp.firstCheckIn) : "—",
        breaks: formatDurationMs(comp.breakMs),
        netWork: formatDurationMs(comp.workMs),
        checkOut: comp.lastCheckOut ? formatIstTime(comp.lastCheckOut) : "—",
        status: comp.state === "COMPLETED" ? "Completed" : comp.state === "WORKING" ? "Working" : "Open",
      });
    }
  }

  const avgBreakMs = completedDays > 0 ? Math.round(totalMonthBreakMs / completedDays) : 0;
  const onTimeRate = completedDays > 0 ? Math.round(((completedDays - lateDays) / completedDays) * 100) : 100;
  // Target work hours so far in month (8h per worked day)
  const expectedWorkMs = Math.max(1, completedDays * 8 * 3600 * 1000);
  const workCompletionPct = Math.min(100, Math.round((totalMonthWorkMs / expectedWorkMs) * 100));

  const corrections = hasPermission(session.role, "ATTENDANCE_ADMIN")
    ? db
        .prepare(
          `SELECT ac.*, e.full_name, e.employee_code
           FROM attendance_corrections ac
           JOIN employees e ON e.id = ac.employee_id
           WHERE ac.tenant_id = ?
           ORDER BY ac.created_at DESC LIMIT 20`
        )
        .all(session.tenantId)
    : db
        .prepare(
          `SELECT ac.*, e.full_name, e.employee_code
           FROM attendance_corrections ac
           JOIN employees e ON e.id = ac.employee_id
           WHERE ac.tenant_id = ? AND ac.employee_id = ?
           ORDER BY ac.created_at DESC LIMIT 20`
        )
        .all(session.tenantId, session.employeeId);

  return NextResponse.json({
    workDate: todayIst,
    shift: {
      name: shift?.name ?? "General Shift",
      startTime: shift?.start_time ?? "11:00",
      endTime: shift?.end_time ?? "20:00",
    },
    today: {
      state: todayComputed.state,
      firstCheckIn: todayComputed.firstCheckIn ? formatIstTime(todayComputed.firstCheckIn) : "—",
      workMs: todayComputed.workMs,
      breakMs: todayComputed.breakMs,
      activeWorkSegmentStartMs: todayComputed.activeWorkSegmentStartMs,
      baseCompletedWorkMs: todayComputed.baseCompletedWorkMs,
      timeline: todayComputed.timeline,
    },
    monthSummary: {
      month: monthPrefix,
      totalWorkPct: workCompletionPct,
      monthToDateDisplay: formatDurationMs(totalMonthWorkMs),
      totalBreaksCount,
      avgBreakDisplay: formatDurationMs(avgBreakMs),
      onTimeRatePct: onTimeRate,
      lateArrivals: lateDays,
    },
    dailyLogs,
    corrections,
  });
}

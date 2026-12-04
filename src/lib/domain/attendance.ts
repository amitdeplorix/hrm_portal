import { getDb } from "@/db/client";
import { newId } from "@/lib/security/crypto";
import { writeAuditLog } from "@/lib/security/audit";

export type AttendanceEventType =
  | "CHECK_IN"
  | "BREAK_START"
  | "BREAK_END"
  | "CHECK_OUT"
  | "APPROVED_REGULARISATION";

export type WorkState = "NOT_STARTED" | "WORKING" | "ON_BREAK" | "COMPLETED";

export interface AttendanceEventRow {
  id: string;
  tenant_id: string;
  employee_id: string;
  work_date: string;
  event_type: AttendanceEventType;
  occurred_at: string;
  source: string;
  idempotency_key: string;
  actor_user_id: string;
  note: string;
}

export function getTodayIstDate(): string {
  // Returns YYYY-MM-DD in Asia/Kolkata
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date());
}

export function formatIstTime(isoTimestamp: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(isoTimestamp));
}

export function formatDurationMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

export interface DailyAttendanceSummary {
  state: WorkState;
  firstCheckIn: string | null;
  lastCheckOut: string | null;
  workMs: number;
  breakMs: number;
  breakCount: number;
  isLate: boolean;
  activeWorkSegmentStartMs: number | null;
  activeBreakSegmentStartMs: number | null;
  baseCompletedWorkMs: number;
  baseCompletedBreakMs: number;
  timeline: Array<{
    id: string;
    label: string;
    eventType: AttendanceEventType;
    occurredAt: string;
    displayTime: string;
    dotColor: "ink" | "orange" | "lavender" | "green";
  }>;
}

export function computeDailyAttendance(
  events: AttendanceEventRow[],
  nowMs: number = Date.now(),
  shiftStartHHMM = "11:00",
  graceMinutes = 15
): DailyAttendanceSummary {
  const sorted = [...events].sort(
    (a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at)
  );

  let state: WorkState = "NOT_STARTED";
  let firstCheckIn: string | null = null;
  let lastCheckOut: string | null = null;
  let workMs = 0;
  let breakMs = 0;
  let workSegmentStartMs: number | null = null;
  let breakSegmentStartMs: number | null = null;
  let breakCount = 0;

  const timeline: Array<{
    id: string;
    label: string;
    eventType: AttendanceEventType;
    occurredAt: string;
    displayTime: string;
    dotColor: "ink" | "orange" | "lavender" | "green";
  }> = [];

  for (const ev of sorted) {
    const t = Date.parse(ev.occurred_at);
    if (ev.event_type === "CHECK_IN") {
      if (!firstCheckIn) firstCheckIn = ev.occurred_at;
      state = "WORKING";
      workSegmentStartMs = t;
      timeline.push({
        id: ev.id,
        label: "Start Work (Check-In)",
        eventType: ev.event_type,
        occurredAt: ev.occurred_at,
        displayTime: formatIstTime(ev.occurred_at),
        dotColor: "ink",
      });
    } else if (ev.event_type === "BREAK_START") {
      if (workSegmentStartMs !== null) {
        workMs += Math.max(0, t - workSegmentStartMs);
        workSegmentStartMs = null;
      }
      breakCount += 1;
      state = "ON_BREAK";
      breakSegmentStartMs = t;
      timeline.push({
        id: ev.id,
        label: `Start Break #${breakCount}`,
        eventType: ev.event_type,
        occurredAt: ev.occurred_at,
        displayTime: formatIstTime(ev.occurred_at),
        dotColor: "orange",
      });
    } else if (ev.event_type === "BREAK_END") {
      if (breakSegmentStartMs !== null) {
        breakMs += Math.max(0, t - breakSegmentStartMs);
        breakSegmentStartMs = null;
      }
      state = "WORKING";
      workSegmentStartMs = t;
      timeline.push({
        id: ev.id,
        label: "Resume Work",
        eventType: ev.event_type,
        occurredAt: ev.occurred_at,
        displayTime: formatIstTime(ev.occurred_at),
        dotColor: "lavender",
      });
    } else if (ev.event_type === "CHECK_OUT") {
      if (workSegmentStartMs !== null) {
        workMs += Math.max(0, t - workSegmentStartMs);
        workSegmentStartMs = null;
      }
      if (breakSegmentStartMs !== null) {
        breakMs += Math.max(0, t - breakSegmentStartMs);
        breakSegmentStartMs = null;
      }
      lastCheckOut = ev.occurred_at;
      state = "COMPLETED";
      timeline.push({
        id: ev.id,
        label: "End Day (Check-Out)",
        eventType: ev.event_type,
        occurredAt: ev.occurred_at,
        displayTime: formatIstTime(ev.occurred_at),
        dotColor: "green",
      });
    } else if (ev.event_type === "APPROVED_REGULARISATION") {
      timeline.push({
        id: ev.id,
        label: ev.note || "Approved Regularisation",
        eventType: ev.event_type,
        occurredAt: ev.occurred_at,
        displayTime: formatIstTime(ev.occurred_at),
        dotColor: "lavender",
      });
    }
  }

  let liveWorkMs = workMs;
  let liveBreakMs = breakMs;
  if (state === "WORKING" && workSegmentStartMs !== null) {
    liveWorkMs += Math.max(0, nowMs - workSegmentStartMs);
  } else if (state === "ON_BREAK" && breakSegmentStartMs !== null) {
    liveBreakMs += Math.max(0, nowMs - breakSegmentStartMs);
  }

  // Determine late arrival relative to shift start in IST
  let isLate = false;
  if (firstCheckIn) {
    const istParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(firstCheckIn));
    const [ch, cm] = istParts.split(":").map(Number);
    const [sh, sm] = shiftStartHHMM.split(":").map(Number);
    const checkMinutes = ch * 60 + cm;
    const shiftMinutes = sh * 60 + sm + graceMinutes;
    isLate = checkMinutes > shiftMinutes;
  }

  return {
    state,
    firstCheckIn,
    lastCheckOut,
    workMs: liveWorkMs,
    breakMs: liveBreakMs,
    breakCount,
    isLate,
    activeWorkSegmentStartMs: workSegmentStartMs,
    activeBreakSegmentStartMs: breakSegmentStartMs,
    baseCompletedWorkMs: workMs,
    baseCompletedBreakMs: breakMs,
    timeline,
  };
}

export function recordAttendancePunch(params: {
  tenantId: string;
  employeeId: string;
  actorUserId: string;
  actorRole: string;
  eventType: Exclude<AttendanceEventType, "APPROVED_REGULARISATION">;
  idempotencyKey: string;
  workDate?: string;
  occurredAt?: string;
  source?: string;
  note?: string;
}): {
  created: boolean;
  event: AttendanceEventRow;
  summary: ReturnType<typeof computeDailyAttendance>;
} {
  const db = getDb();
  const workDate = params.workDate ?? getTodayIstDate();
  const occurredAt = params.occurredAt ?? new Date().toISOString();

  // Check idempotency key first
  const existing = db
    .prepare(
      `SELECT * FROM attendance_events
       WHERE tenant_id = ? AND employee_id = ? AND idempotency_key = ?`
    )
    .get(params.tenantId, params.employeeId, params.idempotencyKey) as AttendanceEventRow | undefined;

  const dayEvents = db
    .prepare(
      `SELECT * FROM attendance_events
       WHERE tenant_id = ? AND employee_id = ? AND work_date = ?
       ORDER BY occurred_at ASC`
    )
    .all(params.tenantId, params.employeeId, workDate) as unknown as AttendanceEventRow[];

  if (existing) {
    return {
      created: false,
      event: existing,
      summary: computeDailyAttendance(dayEvents),
    };
  }

  const current = computeDailyAttendance(dayEvents);

  // Strict state machine validation
  if (params.eventType === "CHECK_IN") {
    if (current.state !== "NOT_STARTED") {
      throw new Error(`Cannot CHECK_IN while in state ${current.state}`);
    }
  } else if (params.eventType === "BREAK_START") {
    if (current.state !== "WORKING") {
      throw new Error(`Cannot start break while in state ${current.state}`);
    }
  } else if (params.eventType === "BREAK_END") {
    if (current.state !== "ON_BREAK") {
      throw new Error(`Cannot resume work while in state ${current.state}`);
    }
  } else if (params.eventType === "CHECK_OUT") {
    if (current.state !== "WORKING" && current.state !== "ON_BREAK") {
      throw new Error(`Cannot check out while in state ${current.state}`);
    }
  }

  const id = newId("att");
  db.prepare(
    `INSERT INTO attendance_events (
      id, tenant_id, employee_id, work_date, event_type, occurred_at,
      source, idempotency_key, actor_user_id, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.tenantId,
    params.employeeId,
    workDate,
    params.eventType,
    occurredAt,
    params.source ?? "WEB",
    params.idempotencyKey,
    params.actorUserId,
    params.note ?? "",
    new Date().toISOString()
  );

  const updatedEvents = db
    .prepare(
      `SELECT * FROM attendance_events
       WHERE tenant_id = ? AND employee_id = ? AND work_date = ?
       ORDER BY occurred_at ASC`
    )
    .all(params.tenantId, params.employeeId, workDate) as unknown as AttendanceEventRow[];

  writeAuditLog({
    tenantId: params.tenantId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: `ATTENDANCE_${params.eventType}`,
    entityType: "attendance_event",
    entityId: id,
    after: { employeeId: params.employeeId, workDate, eventType: params.eventType, occurredAt },
  });

  const inserted = updatedEvents.find((e) => e.id === id)!;
  return {
    created: true,
    event: inserted,
    summary: computeDailyAttendance(updatedEvents),
  };
}

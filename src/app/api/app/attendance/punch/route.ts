import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { recordAttendancePunch } from "@/lib/domain/attendance";

const punchSchema = z.object({
  eventType: z.enum(["CHECK_IN", "BREAK_START", "BREAK_END", "CHECK_OUT"]),
  idempotencyKey: z.string().min(6).max(128),
  note: z.string().max(300).optional(),
});

export async function POST(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession("ATTENDANCE_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;

  if (!session.employeeId) {
    return NextResponse.json({ error: "No employee record linked to this account" }, { status: 400 });
  }

  const parsed = await parseJsonBody(req, punchSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await recordAttendancePunch({
      tenantId: session.tenantId,
      employeeId: session.employeeId,
      actorUserId: session.userId,
      actorRole: session.role,
      eventType: parsed.data.eventType,
      idempotencyKey: parsed.data.idempotencyKey,
      note: parsed.data.note,
    });
    return NextResponse.json({
      ok: true,
      created: result.created,
      state: result.summary.state,
      workMs: result.summary.workMs,
      breakMs: result.summary.breakMs,
      timeline: result.summary.timeline,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Attendance punch rejected";
    return NextResponse.json({ error: msg }, { status: 409 });
  }
}

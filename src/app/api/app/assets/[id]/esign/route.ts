import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { parseJsonBody } from "@/lib/http";
import { requireTenantSession } from "@/lib/security/auth";
import { writeAuditLog } from "@/lib/security/audit";

const esignSchema = z.object({
  signerName: z.string().min(2).max(120),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await ensureSeeded();
  const auth = await requireTenantSession("ASSET_SELF");
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { id } = await context.params;

  const parsed = await parseJsonBody(req, esignSchema);
  if (!parsed.ok) return parsed.response;

  const db = await getDb();
  const asset = await db.get<{
    id: string;
    assigned_employee_id: string | null;
    handover_status: string;
    asset_code: string;
  }>(`SELECT * FROM assets WHERE id = ? AND tenant_id = ?`, id, session.tenantId);

  if (!asset) {
    return NextResponse.json({ error: "Asset not found" }, { status: 404 });
  }
  if (asset.assigned_employee_id !== session.employeeId) {
    return NextResponse.json({ error: "Forbidden: asset is not assigned to you" }, { status: 403 });
  }
  if (asset.handover_status !== "PENDING_ESIGN") {
    return NextResponse.json({ error: "Asset handover is not awaiting signature" }, { status: 400 });
  }

  const now = new Date().toISOString();
  await db.run(
    `UPDATE assets SET handover_status = 'ASSIGNED', esign_signed_at = ?, esign_signer_name = ?
     WHERE id = ? AND tenant_id = ?`,
    now,
    parsed.data.signerName.trim(),
    id,
    session.tenantId
  );

  await writeAuditLog({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    actorRole: session.role,
    action: "ASSET_HANDOVER_ESIGNED",
    entityType: "asset",
    entityId: id,
    after: { assetCode: asset.asset_code, signerName: parsed.data.signerName.trim() },
  });

  return NextResponse.json({ ok: true, handoverStatus: "ASSIGNED" });
}

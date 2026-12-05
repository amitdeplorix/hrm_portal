import { getDb } from "@/db/client";
import { newId } from "./crypto";

export interface AuditEntryInput {
  tenantId: string | null;
  actorUserId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  sessionId?: string;
  ipAddress?: string;
}

export async function writeAuditLog(input: AuditEntryInput): Promise<string> {
  const db = await getDb();
  const id = newId("aud");
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO audit_logs (
      id, tenant_id, actor_user_id, actor_role, action,
      entity_type, entity_id, before_json, after_json, reason,
      session_id, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.tenantId,
    input.actorUserId,
    input.actorRole,
    input.action,
    input.entityType,
    input.entityId,
    input.before !== undefined ? JSON.stringify(input.before) : null,
    input.after !== undefined ? JSON.stringify(input.after) : null,
    input.reason ?? "",
    input.sessionId ?? "",
    input.ipAddress ?? "",
    now
  );
  return id;
}

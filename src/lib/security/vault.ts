import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { signVaultToken, verifyVaultToken } from "./crypto";
import { getSupabaseAdminClient, getSupabaseVaultBucket, isSupabaseConfigured } from "@/lib/supabase/server";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "text/csv",
]);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function resolveVaultRoot(): string {
  if (process.env.DEPLORIX_VAULT_DIR) {
    return path.resolve(process.env.DEPLORIX_VAULT_DIR);
  }
  return path.resolve(process.cwd(), ".vault");
}

function assertSafeKey(tenantId: string, storageKey: string): string {
  const root = resolveVaultRoot();
  const tenantDir = path.resolve(root, tenantId);
  const fullPath = path.resolve(tenantDir, storageKey);
  if (!fullPath.startsWith(tenantDir + path.sep)) {
    throw new Error("Invalid vault storage path");
  }
  return fullPath;
}

export function saveToPrivateVault(params: {
  tenantId: string;
  mimeType: string;
  buffer: Buffer;
  originalName: string;
}): { storageKey: string; sizeBytes: number; safeFileName: string } {
  if (!ALLOWED_MIME_TYPES.has(params.mimeType)) {
    throw new Error(`Unsupported file type: ${params.mimeType}`);
  }
  if (params.buffer.byteLength === 0 || params.buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new Error("File size must be between 1 byte and 5 MB");
  }

  const extMap: Record<string, string> = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "text/plain": ".txt",
    "text/csv": ".csv",
  };
  const ext = extMap[params.mimeType] ?? ".bin";
  const storageKey = `${crypto.randomUUID()}${ext}`;
  const safeFileName =
    path.basename(params.originalName).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || `doc${ext}`;

  const destPath = assertSafeKey(params.tenantId, storageKey);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, params.buffer);

  return {
    storageKey,
    sizeBytes: params.buffer.byteLength,
    safeFileName,
  };
}

export function readFromPrivateVault(tenantId: string, storageKey: string): Buffer {
  const fullPath = assertSafeKey(tenantId, storageKey);
  if (!fs.existsSync(fullPath)) {
    throw new Error("Document payload not found in vault");
  }
  return fs.readFileSync(fullPath);
}

/**
 * Dual-mode vault upload: uses Supabase Private Storage Bucket when configured,
 * falling back to off-root .vault/ directory in local/test mode.
 */
export async function saveToVaultAsync(params: {
  tenantId: string;
  mimeType: string;
  buffer: Buffer;
  originalName: string;
}): Promise<{ storageKey: string; sizeBytes: number; safeFileName: string }> {
  const localSaved = saveToPrivateVault(params);
  if (isSupabaseConfigured()) {
    const supabase = getSupabaseAdminClient();
    const bucket = getSupabaseVaultBucket();
    const objectPath = `${params.tenantId}/${localSaved.storageKey}`;
    const { error } = await supabase.storage
      .from(bucket)
      .upload(objectPath, params.buffer, { contentType: params.mimeType, upsert: false });
    if (error) {
      throw new Error(`Supabase vault upload failed: ${error.message}`);
    }
  }
  return localSaved;
}

export async function readFromVaultAsync(tenantId: string, storageKey: string): Promise<Buffer> {
  if (isSupabaseConfigured()) {
    const supabase = getSupabaseAdminClient();
    const bucket = getSupabaseVaultBucket();
    const objectPath = `${tenantId}/${storageKey}`;
    const { data, error } = await supabase.storage.from(bucket).download(objectPath);
    if (!error && data) {
      return Buffer.from(await data.arrayBuffer());
    }
  }
  return readFromPrivateVault(tenantId, storageKey);
}

export function createShortLivedDownloadUrl(params: {
  docId: string;
  tenantId: string;
  userId: string;
  ttlSeconds?: number;
}): string {
  const ttlMs = (params.ttlSeconds ?? 120) * 1000;
  const token = signVaultToken({
    docId: params.docId,
    tenantId: params.tenantId,
    userId: params.userId,
    exp: Date.now() + ttlMs,
  });
  return `/api/documents/${encodeURIComponent(params.docId)}/download?token=${encodeURIComponent(token)}`;
}

export { verifyVaultToken };

import fs from "node:fs";
import os from "node:os";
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
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return path.join(os.tmpdir(), "deplorix-vault");
  }
  return path.resolve(process.cwd(), ".vault");
}

function prepareVaultObject(params: {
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

  return {
    storageKey,
    sizeBytes: params.buffer.byteLength,
    safeFileName,
  };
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
  const prepared = prepareVaultObject(params);
  const destPath = assertSafeKey(params.tenantId, prepared.storageKey);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, params.buffer);
  return prepared;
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
  if (isSupabaseConfigured()) {
    const prepared = prepareVaultObject(params);
    const supabase = getSupabaseAdminClient();
    const bucket = getSupabaseVaultBucket();
    const objectPath = `${params.tenantId}/${prepared.storageKey}`;
    let { error } = await supabase.storage
      .from(bucket)
      .upload(objectPath, params.buffer, { contentType: params.mimeType, upsert: false });

    if (error && error.message.toLowerCase().includes("not found")) {
      await supabase.storage
        .createBucket(bucket, {
          public: false,
          fileSizeLimit: MAX_UPLOAD_BYTES,
          allowedMimeTypes: Array.from(ALLOWED_MIME_TYPES),
        })
        .catch(() => {});
      const retry = await supabase.storage
        .from(bucket)
        .upload(objectPath, params.buffer, { contentType: params.mimeType, upsert: false });
      error = retry.error;
    }

    if (error) {
      throw new Error(`Supabase vault upload failed: ${error.message}`);
    }
    return prepared;
  }
  return saveToPrivateVault(params);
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

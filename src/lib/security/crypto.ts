import crypto from "node:crypto";

const globalForSecret = globalThis as unknown as { __deplorixVaultSecret?: string };

function getServerSigningSecret(): string {
  if (process.env.DEPLORIX_SIGNING_SECRET && process.env.DEPLORIX_SIGNING_SECRET.length >= 32) {
    return process.env.DEPLORIX_SIGNING_SECRET;
  }
  if (!globalForSecret.__deplorixVaultSecret) {
    // Ephemeral per-process secret in local dev if env not set; production must set DEPLORIX_SIGNING_SECRET
    globalForSecret.__deplorixVaultSecret = crypto
      .createHash("sha256")
      .update(`${process.cwd()}|deplorix-flow-dev-secret-v1`)
      .digest("hex");
  }
  return globalForSecret.__deplorixVaultSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, expectedHex] = parts;
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function newId(prefix = ""): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export interface SignedVaultPayload {
  docId: string;
  tenantId: string;
  userId: string;
  exp: number; // epoch ms
}

export function signVaultToken(payload: SignedVaultPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getServerSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyVaultToken(token: string): SignedVaultPayload | null {
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getServerSigningSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SignedVaultPayload;
    if (!parsed.docId || !parsed.tenantId || !parsed.userId || typeof parsed.exp !== "number") {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function maskPan(pan: string): string {
  if (!pan || pan.length < 4) return "****";
  return `${"*".repeat(Math.max(0, pan.length - 4))}${pan.slice(-4)}`;
}

export function maskBankAccount(accountNumber: string): string {
  if (!accountNumber || accountNumber.length < 4) return "****";
  return `XXXX-XXXX-${accountNumber.slice(-4)}`;
}

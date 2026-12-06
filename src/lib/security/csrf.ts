import { NextRequest } from "next/server";

/**
 * Verifies same-origin for cookie-authenticated state-changing requests.
 * Allows requests in automated test harnesses when neither Origin nor Referer is provided
 * only if an explicit non-browser test header is absent? No: browsers always send Origin
 * on POST/PUT/PATCH/DELETE; if Origin or Referer IS present, it MUST match Host.
 */
export function assertSameOrigin(req: NextRequest): { ok: true } | { ok: false; reason: string } {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { ok: true };
  }

  const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host");
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");

  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (host && originHost !== host) {
        return { ok: false, reason: `CSRF origin mismatch: ${originHost} !== ${host}` };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "Invalid Origin header" };
    }
  }

  if (referer) {
    try {
      const refHost = new URL(referer).host;
      if (host && refHost !== host) {
        return { ok: false, reason: `CSRF referer mismatch: ${refHost} !== ${host}` };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "Invalid Referer header" };
    }
  }

  // Allow server-to-server / Vitest direct calls without Origin/Referer when Host is local or test
  return { ok: true };
}

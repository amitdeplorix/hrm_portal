import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function cleanEnvValue(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, "");
}

export function isSupabaseConfigured(): boolean {
  const url = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const serviceKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  return Boolean(
    url &&
      serviceKey &&
      !url.includes("YOUR_PROJECT_REF") &&
      !serviceKey.includes("YOUR_SUPABASE_SERVICE_ROLE_KEY")
  );
}

/**
 * Server-only Supabase admin client using service-role credentials.
 * Never import this file from client components.
 */
export function getSupabaseAdminClient(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("Security violation: Supabase service-role client cannot run in browser code");
  }
  const url = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const serviceKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !serviceKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function getSupabaseVaultBucket(): string {
  return cleanEnvValue(process.env.SUPABASE_VAULT_BUCKET) || "deplorix-vault";
}

import { NextResponse } from "next/server";
import { getDb, isPostgresConfigured } from "@/db/client";
import { isSupabaseConfigured } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const postgresConfigured = isPostgresConfigured();
  const supabaseStorage = isSupabaseConfigured();
  const onVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

  try {
    const db = await getDb();
    await db.get<{ ok: number }>(`SELECT 1 AS ok`);
    return NextResponse.json({
      ok: true,
      database: postgresConfigured ? "postgres" : "sqlite-fallback",
      ephemeralVercelSqlite: onVercel && !postgresConfigured,
      supabaseStorage,
      environment: onVercel ? "vercel" : "local",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Database connection failed";
    return NextResponse.json(
      {
        ok: false,
        database: postgresConfigured ? "postgres" : "sqlite-fallback",
        supabaseStorage,
        environment: onVercel ? "vercel" : "local",
        error: message,
      },
      { status: 503 }
    );
  }
}

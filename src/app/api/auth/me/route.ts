import { NextResponse } from "next/server";
import { ensureSeeded } from "@/db/seed";
import { getServerSession } from "@/lib/security/auth";

export async function GET() {
  await ensureSeeded();
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ authenticated: false, user: null }, { status: 401 });
  }
  return NextResponse.json({ authenticated: true, user: session });
}

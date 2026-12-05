import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requireTenantSession } from "@/lib/security/auth";

export async function GET(req: NextRequest) {
  await ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const like = `%${q}%`;
  const db = await getDb();

  const employees = await db.all<{
    id: string;
    employee_code: string;
    full_name: string;
    department: string | null;
  }>(
    `SELECT e.id, e.employee_code, e.full_name, d.name AS department
     FROM employees e
     LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.tenant_id = ? AND e.is_active = 1
       AND (lower(e.full_name) LIKE ? OR lower(e.employee_code) LIKE ? OR lower(COALESCE(d.name, '')) LIKE ?)
     LIMIT 5`,
    session.tenantId,
    like,
    like,
    like
  );

  const policies = await db.all<{ id: string; title: string; version: string }>(
    `SELECT id, title, version FROM policies WHERE tenant_id = ? AND lower(title) LIKE ? LIMIT 4`,
    session.tenantId,
    like
  );

  const results = [
    ...employees.map((e) => ({
      type: "Employee",
      id: e.id,
      title: `${e.full_name} (${e.employee_code})`,
      subtitle: e.department ?? "Team",
      href: `/app/directory?selected=${encodeURIComponent(e.id)}`,
    })),
    ...policies.map((p) => ({
      type: "Policy",
      id: p.id,
      title: p.title,
      subtitle: `Version ${p.version}`,
      href: "/app/policies",
    })),
  ];

  return NextResponse.json({ results });
}

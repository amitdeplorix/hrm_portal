import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requireTenantSession } from "@/lib/security/auth";

export async function GET(req: NextRequest) {
  ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const like = `%${q}%`;
  const db = getDb();

  const employees = db
    .prepare(
      `SELECT e.id, e.employee_code, e.full_name, d.name AS department
       FROM employees e
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE e.tenant_id = ? AND e.is_active = 1
         AND (e.full_name LIKE ? OR e.employee_code LIKE ? OR d.name LIKE ?)
       LIMIT 5`
    )
    .all(session.tenantId, like, like, like) as Array<{
    id: string;
    employee_code: string;
    full_name: string;
    department: string | null;
  }>;

  const policies = db
    .prepare(
      `SELECT id, title, version FROM policies WHERE tenant_id = ? AND title LIKE ? LIMIT 4`
    )
    .all(session.tenantId, like) as Array<{ id: string; title: string; version: string }>;

  const tickets = db
    .prepare(
      `SELECT id, ticket_code, subject, status FROM helpdesk_tickets
       WHERE tenant_id = ? AND (subject LIKE ? OR ticket_code LIKE ?)
         AND (? IN ('SUPER_ADMIN', 'HR_ADMIN', 'AUDITOR') OR employee_id = ?)
       LIMIT 4`
    )
    .all(session.tenantId, like, like, session.role, session.employeeId ?? "") as Array<{
    id: string;
    ticket_code: string;
    subject: string;
    status: string;
  }>;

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
    ...tickets.map((t) => ({
      type: "Ticket",
      id: t.id,
      title: `${t.ticket_code}: ${t.subject}`,
      subtitle: t.status,
      href: "/app/requests",
    })),
  ];

  return NextResponse.json({ results });
}

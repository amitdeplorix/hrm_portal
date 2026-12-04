import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ensureSeeded } from "@/db/seed";
import { requireTenantSession } from "@/lib/security/auth";
import { hasPermission } from "@/lib/security/rbac";
import { createShortLivedDownloadUrl } from "@/lib/security/vault";

export async function GET() {
  ensureSeeded();
  const auth = await requireTenantSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const db = getDb();

  const canDocAdmin = hasPermission(session.role, "DOCUMENT_ADMIN");
  const canProbation = hasPermission(session.role, "PROBATION_REVIEW");
  const canExpenseApprove = hasPermission(session.role, "EXPENSE_APPROVE");
  const canAudit = hasPermission(session.role, "AUDIT_READ");
  const canDpdp = hasPermission(session.role, "DPDP_ADMIN");

  // Policies + employee acknowledgement state
  const policies = db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM policy_acknowledgements pa WHERE pa.policy_id = p.id AND pa.tenant_id = p.tenant_id) AS ack_total,
        (SELECT COUNT(*) FROM employees e WHERE e.tenant_id = p.tenant_id AND e.is_active = 1) AS emp_total,
        (SELECT COUNT(*) FROM policy_acknowledgements pa WHERE pa.policy_id = p.id AND pa.employee_id = ?) AS self_acked
       FROM policies p WHERE p.tenant_id = ? ORDER BY p.published_at DESC`
    )
    .all(session.employeeId ?? "", session.tenantId) as Array<{
    id: string;
    title: string;
    version: string;
    summary: string;
    content_markdown: string;
    is_mandatory: number;
    due_date: string;
    published_at: string;
    ack_total: number;
    emp_total: number;
    self_acked: number;
  }>;

  // Private vault documents
  const rawDocs = canDocAdmin
    ? db
        .prepare(
          `SELECT d.*, e.full_name, e.employee_code
           FROM documents d
           LEFT JOIN employees e ON e.id = d.employee_id
           WHERE d.tenant_id = ? ORDER BY d.created_at DESC`
        )
        .all(session.tenantId)
    : db
        .prepare(
          `SELECT d.*, e.full_name, e.employee_code
           FROM documents d
           LEFT JOIN employees e ON e.id = d.employee_id
           WHERE d.tenant_id = ? AND (d.employee_id = ? OR d.employee_id IS NULL)
           ORDER BY d.created_at DESC`
        )
        .all(session.tenantId, session.employeeId ?? "");

  const documents = (
    rawDocs as Array<{
      id: string;
      employee_id: string | null;
      full_name: string | null;
      employee_code: string | null;
      category: string;
      title: string;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      verification_status: string;
      created_at: string;
    }>
  ).map((d) => ({
    id: d.id,
    employeeId: d.employee_id,
    employeeName: d.full_name ?? "Company Vault",
    employeeCode: d.employee_code ?? "—",
    category: d.category,
    title: d.title,
    fileName: d.file_name,
    mimeType: d.mime_type,
    sizeBytes: d.size_bytes,
    verificationStatus: d.verification_status,
    createdAt: d.created_at,
    downloadUrl: createShortLivedDownloadUrl({
      docId: d.id,
      tenantId: session.tenantId,
      userId: session.userId,
    }),
  }));

  // Assets
  const assets = hasPermission(session.role, "ASSET_ADMIN")
    ? db
        .prepare(
          `SELECT a.*, e.full_name, e.employee_code
           FROM assets a
           LEFT JOIN employees e ON e.id = a.assigned_employee_id
           WHERE a.tenant_id = ? ORDER BY a.created_at DESC`
        )
        .all(session.tenantId)
    : db
        .prepare(
          `SELECT a.*, e.full_name, e.employee_code
           FROM assets a
           LEFT JOIN employees e ON e.id = a.assigned_employee_id
           WHERE a.tenant_id = ? AND a.assigned_employee_id = ? ORDER BY a.created_at DESC`
        )
        .all(session.tenantId, session.employeeId ?? "");

  // Probation reviews
  const probationReviews = canProbation
    ? db
        .prepare(
          `SELECT pr.*, e.full_name, e.employee_code, d.name AS department_name
           FROM probation_reviews pr
           JOIN employees e ON e.id = pr.employee_id
           LEFT JOIN departments d ON d.id = e.department_id
           WHERE pr.tenant_id = ? ORDER BY pr.scheduled_date ASC`
        )
        .all(session.tenantId)
    : [];

  // Expenses
  const expenses = canExpenseApprove
    ? db
        .prepare(
          `SELECT ec.*, e.full_name, e.employee_code
           FROM expense_claims ec
           JOIN employees e ON e.id = ec.employee_id
           WHERE ec.tenant_id = ? ORDER BY ec.created_at DESC`
        )
        .all(session.tenantId)
    : db
        .prepare(
          `SELECT ec.*, e.full_name, e.employee_code
           FROM expense_claims ec
           JOIN employees e ON e.id = ec.employee_id
           WHERE ec.tenant_id = ? AND ec.employee_id = ? ORDER BY ec.created_at DESC`
        )
        .all(session.tenantId, session.employeeId ?? "");

  // Helpdesk
  const tickets = hasPermission(session.role, "HELPDESK_ADMIN")
    ? db
        .prepare(
          `SELECT ht.*, e.full_name, e.employee_code
           FROM helpdesk_tickets ht
           JOIN employees e ON e.id = ht.employee_id
           WHERE ht.tenant_id = ? ORDER BY ht.created_at DESC`
        )
        .all(session.tenantId)
    : db
        .prepare(
          `SELECT ht.*, e.full_name, e.employee_code
           FROM helpdesk_tickets ht
           JOIN employees e ON e.id = ht.employee_id
           WHERE ht.tenant_id = ? AND ht.employee_id = ? ORDER BY ht.created_at DESC`
        )
        .all(session.tenantId, session.employeeId ?? "");

  // DPDP requests
  const dataRequests = canDpdp
    ? db
        .prepare(
          `SELECT dr.*, e.full_name, e.employee_code
           FROM data_requests dr
           JOIN employees e ON e.id = dr.employee_id
           WHERE dr.tenant_id = ? ORDER BY dr.created_at DESC`
        )
        .all(session.tenantId)
    : db
        .prepare(
          `SELECT dr.*, e.full_name, e.employee_code
           FROM data_requests dr
           JOIN employees e ON e.id = dr.employee_id
           WHERE dr.tenant_id = ? AND dr.employee_id = ? ORDER BY dr.created_at DESC`
        )
        .all(session.tenantId, session.employeeId ?? "");

  // Audit logs
  const auditLogs = canAudit
    ? db
        .prepare(
          `SELECT al.*, u.email AS actor_email
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.actor_user_id
           WHERE al.tenant_id = ? ORDER BY al.created_at DESC LIMIT 40`
        )
        .all(session.tenantId)
    : [];

  return NextResponse.json({
    permissions: {
      canDocAdmin,
      canPolicyWrite: hasPermission(session.role, "POLICY_WRITE"),
      canProbation,
      canExpenseApprove,
      canHelpdeskAdmin: hasPermission(session.role, "HELPDESK_ADMIN"),
      canAudit,
      canDpdp,
    },
    policies: policies.map((p) => ({
      id: p.id,
      title: p.title,
      version: p.version,
      summary: p.summary,
      contentMarkdown: p.content_markdown,
      isMandatory: p.is_mandatory === 1,
      dueDate: p.due_date,
      publishedAt: p.published_at,
      ackCount: p.ack_total,
      totalEmployees: p.emp_total,
      selfAcknowledged: p.self_acked > 0,
    })),
    documents,
    assets,
    probationReviews,
    expenses,
    tickets,
    dataRequests,
    auditLogs,
  });
}

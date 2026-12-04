export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price_per_seat_inr INTEGER NOT NULL,
  base_fee_inr INTEGER NOT NULL DEFAULT 0,
  max_seats INTEGER NOT NULL,
  trial_days INTEGER NOT NULL DEFAULT 14,
  features_json TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  industry TEXT NOT NULL DEFAULT 'Technology',
  company_size TEXT NOT NULL DEFAULT '1-50',
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  state TEXT NOT NULL DEFAULT 'Karnataka',
  country TEXT NOT NULL DEFAULT 'India',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'ACTIVE', -- TRIAL | ACTIVE | SUSPENDED
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  seat_limit INTEGER NOT NULL DEFAULT 25,
  trial_ends_at TEXT,
  setup_step INTEGER NOT NULL DEFAULT 1,
  setup_completed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  status TEXT NOT NULL DEFAULT 'TRIALING', -- TRIALING | ACTIVE | PAST_DUE | SUSPENDED
  billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  gstin TEXT NOT NULL DEFAULT '',
  amount_inr INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT NOT NULL,
  company_size TEXT NOT NULL DEFAULT '1-50',
  phone TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'website',
  utm_source TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'NEW', -- NEW | CONTACTED | DEMO_BOOKED | TRIAL | WON | LOST
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE, -- NULL only for PLATFORM_OWNER
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL, -- PLATFORM_OWNER | SUPER_ADMIN | HR_ADMIN | PAYROLL_ADMIN | MANAGER | EMPLOYEE | FINANCE_APPROVER | AUDITOR
  is_active INTEGER NOT NULL DEFAULT 1,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  last_login_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  impersonation_session_id TEXT,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_impersonation_sessions (
  id TEXT PRIMARY KEY,
  platform_user_id TEXT NOT NULL REFERENCES users(id),
  target_tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  approved_by_user_id TEXT REFERENCES users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | REVOKED | EXPIRED
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, name)
);

CREATE TABLE IF NOT EXISTS designations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, title)
);

CREATE TABLE IF NOT EXISTS work_locations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'India',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL, -- HH:MM 24h
  end_time TEXT NOT NULL,   -- HH:MM 24h
  grace_minutes INTEGER NOT NULL DEFAULT 15,
  break_minutes INTEGER NOT NULL DEFAULT 60,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  preferred_name TEXT NOT NULL DEFAULT '',
  work_email TEXT NOT NULL,
  personal_email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  dob TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  emergency_contact_name TEXT NOT NULL DEFAULT '',
  emergency_contact_phone TEXT NOT NULL DEFAULT '',
  department_id TEXT REFERENCES departments(id),
  designation_id TEXT REFERENCES designations(id),
  manager_employee_id TEXT REFERENCES employees(id),
  work_location_id TEXT REFERENCES work_locations(id),
  shift_id TEXT REFERENCES shifts(id),
  joining_date TEXT NOT NULL,
  probation_end_date TEXT NOT NULL DEFAULT '',
  confirmation_date TEXT NOT NULL DEFAULT '',
  employment_type TEXT NOT NULL DEFAULT 'Full-Time',
  lifecycle_status TEXT NOT NULL DEFAULT 'Active', -- Pre-joining | Onboarding | Active | Probation | Confirmed | Notice | Exited | Alumni
  avatar_url TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, employee_code),
  UNIQUE(tenant_id, work_email)
);

CREATE TABLE IF NOT EXISTS employee_bank_details (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL UNIQUE REFERENCES employees(id) ON DELETE CASCADE,
  account_holder TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  ifsc_code TEXT NOT NULL,
  account_type TEXT NOT NULL DEFAULT 'Savings',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS employee_statutory_details (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL UNIQUE REFERENCES employees(id) ON DELETE CASCADE,
  pan TEXT NOT NULL DEFAULT '',
  uan_pf TEXT NOT NULL DEFAULT '',
  esic_number TEXT NOT NULL DEFAULT '',
  tax_regime TEXT NOT NULL DEFAULT 'NEW', -- NEW | OLD
  kyc_verified INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS employee_salary_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  effective_from TEXT NOT NULL,
  annual_ctc_inr INTEGER NOT NULL,
  monthly_basic_inr INTEGER NOT NULL,
  monthly_hra_inr INTEGER NOT NULL,
  monthly_special_inr INTEGER NOT NULL,
  monthly_conveyance_inr INTEGER NOT NULL DEFAULT 0,
  pf_applicable INTEGER NOT NULL DEFAULT 1,
  esi_applicable INTEGER NOT NULL DEFAULT 0,
  pt_applicable INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL DEFAULT 'Initial Offer',
  approved_by_user_id TEXT,
  is_current INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL, -- YYYY-MM-DD in tenant TZ
  event_type TEXT NOT NULL, -- CHECK_IN | BREAK_START | BREAK_END | CHECK_OUT | APPROVED_REGULARISATION
  occurred_at TEXT NOT NULL, -- ISO UTC timestamp
  source TEXT NOT NULL DEFAULT 'WEB',
  idempotency_key TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, employee_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS attendance_corrections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  requested_check_in TEXT NOT NULL,
  requested_check_out TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | REJECTED
  reviewed_by_user_id TEXT,
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leave_types (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  annual_quota REAL NOT NULL,
  carry_forward_max REAL NOT NULL DEFAULT 0,
  paid INTEGER NOT NULL DEFAULT 1,
  color_token TEXT NOT NULL DEFAULT 'lavender',
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, code)
);

CREATE TABLE IF NOT EXISTS leave_balances (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id TEXT NOT NULL REFERENCES leave_types(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  allocated REAL NOT NULL,
  used REAL NOT NULL DEFAULT 0,
  pending REAL NOT NULL DEFAULT 0,
  UNIQUE(tenant_id, employee_id, leave_type_id, year)
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id TEXT NOT NULL REFERENCES leave_types(id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days_count REAL NOT NULL,
  is_half_day INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | REJECTED | CANCELLED
  approver_user_id TEXT,
  rejection_reason TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holidays (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  holiday_date TEXT NOT NULL,
  holiday_type TEXT NOT NULL DEFAULT 'National',
  is_mandatory INTEGER NOT NULL DEFAULT 1,
  location_scope TEXT NOT NULL DEFAULT 'All Locations',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_month TEXT NOT NULL, -- YYYY-MM
  status TEXT NOT NULL DEFAULT 'DRAFT', -- DRAFT | REVIEW | APPROVED | LOCKED | PAID | REOPENED
  payment_status TEXT NOT NULL DEFAULT 'NOT_INITIATED', -- NOT_INITIATED | PROCESSING | PARTIALLY_PAID | PAID | FAILED
  total_gross_inr INTEGER NOT NULL DEFAULT 0,
  total_deductions_inr INTEGER NOT NULL DEFAULT 0,
  total_net_inr INTEGER NOT NULL DEFAULT 0,
  employee_count INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT NOT NULL,
  approved_by_user_id TEXT,
  locked_by_user_id TEXT,
  locked_at TEXT,
  reopen_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(tenant_id, period_month)
);

CREATE TABLE IF NOT EXISTS payroll_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  salary_version_id TEXT NOT NULL REFERENCES employee_salary_versions(id),
  paid_days REAL NOT NULL,
  working_days REAL NOT NULL,
  basic_inr INTEGER NOT NULL,
  hra_inr INTEGER NOT NULL,
  special_inr INTEGER NOT NULL,
  conveyance_inr INTEGER NOT NULL,
  bonus_inr INTEGER NOT NULL DEFAULT 0,
  reimbursement_inr INTEGER NOT NULL DEFAULT 0,
  pf_employee_inr INTEGER NOT NULL DEFAULT 0,
  esi_employee_inr INTEGER NOT NULL DEFAULT 0,
  pt_inr INTEGER NOT NULL DEFAULT 0,
  tds_inr INTEGER NOT NULL DEFAULT 0,
  other_deduction_inr INTEGER NOT NULL DEFAULT 0,
  gross_inr INTEGER NOT NULL,
  total_deductions_inr INTEGER NOT NULL,
  net_pay_inr INTEGER NOT NULL,
  adjustment_note TEXT NOT NULL DEFAULT '',
  validation_flags_json TEXT NOT NULL DEFAULT '[]',
  payment_status TEXT NOT NULL DEFAULT 'NOT_INITIATED',
  payment_reference TEXT NOT NULL DEFAULT '',
  paid_at TEXT,
  UNIQUE(payroll_run_id, employee_id)
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT REFERENCES employees(id) ON DELETE CASCADE,
  category TEXT NOT NULL, -- KYC | PAN | BANK | OFFER_LETTER | PAYSLIP | POLICY | OTHER
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | VERIFIED | REJECTED
  verified_by_user_id TEXT,
  verified_at TEXT,
  uploaded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_access_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL, -- VIEW | DOWNLOAD | VERIFY
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  version TEXT NOT NULL,
  summary TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  is_mandatory INTEGER NOT NULL DEFAULT 1,
  due_date TEXT NOT NULL DEFAULT '',
  published_by_user_id TEXT NOT NULL,
  published_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policy_acknowledgements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  policy_id TEXT NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  acknowledged_at TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  UNIQUE(tenant_id, policy_id, employee_id)
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  serial_number TEXT NOT NULL,
  assigned_employee_id TEXT REFERENCES employees(id),
  handover_status TEXT NOT NULL DEFAULT 'AVAILABLE', -- AVAILABLE | PENDING_ESIGN | ASSIGNED | RETURNED
  due_date TEXT NOT NULL DEFAULT '',
  esign_signed_at TEXT,
  esign_signer_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, asset_code)
);

CREATE TABLE IF NOT EXISTS probation_reviews (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  scheduled_date TEXT NOT NULL,
  manager_feedback TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | CONFIRMED | EXTENDED
  reviewed_by_user_id TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS expense_claims (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  amount_inr INTEGER NOT NULL,
  expense_date TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | REJECTED | REIMBURSED
  reviewed_by_user_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS helpdesk_tickets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ticket_code TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'MEDIUM',
  status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN | IN_PROGRESS | RESOLVED | CLOSED
  resolution_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, ticket_code)
);

CREATE TABLE IF NOT EXISTS generated_letters (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  letter_type TEXT NOT NULL, -- OFFER | APPOINTMENT | CONFIRMATION | INCREMENT | EXPERIENCE
  title TEXT NOT NULL,
  body_markdown TEXT NOT NULL,
  issued_by_user_id TEXT NOT NULL,
  issued_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT, -- nullable for platform-level audit events
  actor_user_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  reason TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  version TEXT NOT NULL,
  granted INTEGER NOT NULL DEFAULT 1,
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS data_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  requested_by_user_id TEXT NOT NULL REFERENCES users(id),
  request_type TEXT NOT NULL, -- EXPORT | ERASURE
  status TEXT NOT NULL DEFAULT 'OPEN', -- OPEN | COMPLETED | REJECTED
  resolution_note TEXT NOT NULL DEFAULT '',
  completed_by_user_id TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_employees_tenant ON employees(tenant_id);
CREATE INDEX IF NOT EXISTS idx_attendance_tenant_emp_date ON attendance_events(tenant_id, employee_id, work_date);
CREATE INDEX IF NOT EXISTS idx_leave_req_tenant ON leave_requests(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_payroll_entries_run ON payroll_entries(payroll_run_id);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
`;

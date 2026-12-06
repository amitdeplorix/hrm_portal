-- ==============================================================================
-- DeploriX Flow — Supabase PostgreSQL Schema & Row-Level Security (RLS)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.tenant_id', true), ''),
    NULLIF((auth.jwt() -> 'app_metadata' ->> 'tenant_id'), '')
  );
$$;

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price_per_seat_inr INTEGER NOT NULL,
  base_fee_inr INTEGER NOT NULL DEFAULT 0,
  max_seats INTEGER NOT NULL,
  trial_days INTEGER NOT NULL DEFAULT 14,
  features_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.tenants (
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
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  plan_id TEXT NOT NULL REFERENCES public.subscription_plans(id),
  seat_limit INTEGER NOT NULL DEFAULT 25,
  trial_ends_at TEXT,
  setup_step INTEGER NOT NULL DEFAULT 1,
  setup_completed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES public.subscription_plans(id),
  status TEXT NOT NULL DEFAULT 'TRIALING',
  billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY',
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  gstin TEXT NOT NULL DEFAULT '',
  amount_inr INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT REFERENCES public.tenants(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('PLATFORM_OWNER', 'HR_ADMIN', 'EMPLOYEE')),
  is_active INTEGER NOT NULL DEFAULT 1,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  last_login_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  tenant_id TEXT REFERENCES public.tenants(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  impersonation_session_id TEXT,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.support_impersonation_sessions (
  id TEXT PRIMARY KEY,
  platform_user_id TEXT NOT NULL REFERENCES public.users(id),
  target_tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  approved_by_user_id TEXT REFERENCES public.users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.departments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, name)
);

CREATE TABLE IF NOT EXISTS public.designations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, title)
);

CREATE TABLE IF NOT EXISTS public.work_locations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'India',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.shifts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  grace_minutes INTEGER NOT NULL DEFAULT 15,
  break_minutes INTEGER NOT NULL DEFAULT 60,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.employees (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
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
  department_id TEXT REFERENCES public.departments(id),
  designation_id TEXT REFERENCES public.designations(id),
  manager_employee_id TEXT REFERENCES public.employees(id),
  work_location_id TEXT REFERENCES public.work_locations(id),
  shift_id TEXT REFERENCES public.shifts(id),
  joining_date TEXT NOT NULL,
  probation_end_date TEXT NOT NULL DEFAULT '',
  confirmation_date TEXT NOT NULL DEFAULT '',
  employment_type TEXT NOT NULL DEFAULT 'Full-Time',
  lifecycle_status TEXT NOT NULL DEFAULT 'Active',
  avatar_url TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, employee_code),
  UNIQUE(tenant_id, work_email)
);

CREATE TABLE IF NOT EXISTS public.employee_bank_details (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL UNIQUE REFERENCES public.employees(id) ON DELETE CASCADE,
  account_holder TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  ifsc_code TEXT NOT NULL,
  account_type TEXT NOT NULL DEFAULT 'Savings',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.employee_statutory_details (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL UNIQUE REFERENCES public.employees(id) ON DELETE CASCADE,
  pan TEXT NOT NULL DEFAULT '',
  uan_pf TEXT NOT NULL DEFAULT '',
  esic_number TEXT NOT NULL DEFAULT '',
  tax_regime TEXT NOT NULL DEFAULT 'NEW',
  kyc_verified INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.employee_salary_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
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

CREATE TABLE IF NOT EXISTS public.attendance_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'WEB',
  idempotency_key TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, employee_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.attendance_corrections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  requested_check_in TEXT NOT NULL,
  requested_check_out TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  reviewed_by_user_id TEXT,
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.leave_types (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  annual_quota DOUBLE PRECISION NOT NULL,
  carry_forward_max DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid INTEGER NOT NULL DEFAULT 1,
  color_token TEXT NOT NULL DEFAULT 'lavender',
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, code)
);

CREATE TABLE IF NOT EXISTS public.leave_balances (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type_id TEXT NOT NULL REFERENCES public.leave_types(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  allocated DOUBLE PRECISION NOT NULL,
  used DOUBLE PRECISION NOT NULL DEFAULT 0,
  pending DOUBLE PRECISION NOT NULL DEFAULT 0,
  UNIQUE(tenant_id, employee_id, leave_type_id, year)
);

CREATE TABLE IF NOT EXISTS public.leave_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type_id TEXT NOT NULL REFERENCES public.leave_types(id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days_count DOUBLE PRECISION NOT NULL,
  is_half_day INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  approver_user_id TEXT,
  rejection_reason TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.holidays (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  holiday_date TEXT NOT NULL,
  holiday_type TEXT NOT NULL DEFAULT 'National',
  is_mandatory INTEGER NOT NULL DEFAULT 1,
  location_scope TEXT NOT NULL DEFAULT 'All Locations',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  period_month TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  payment_status TEXT NOT NULL DEFAULT 'NOT_INITIATED',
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

CREATE TABLE IF NOT EXISTS public.payroll_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  payroll_run_id TEXT NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  salary_version_id TEXT NOT NULL REFERENCES public.employee_salary_versions(id),
  paid_days DOUBLE PRECISION NOT NULL,
  working_days DOUBLE PRECISION NOT NULL,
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

CREATE TABLE IF NOT EXISTS public.documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT REFERENCES public.employees(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'PENDING',
  verified_by_user_id TEXT,
  verified_at TEXT,
  uploaded_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.document_access_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id),
  action TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  version TEXT NOT NULL,
  summary TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  is_mandatory INTEGER NOT NULL DEFAULT 1,
  due_date TEXT NOT NULL DEFAULT '',
  published_by_user_id TEXT NOT NULL,
  published_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.policy_acknowledgements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  policy_id TEXT NOT NULL REFERENCES public.policies(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  acknowledged_at TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  UNIQUE(tenant_id, policy_id, employee_id)
);

CREATE TABLE IF NOT EXISTS public.assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  asset_code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  serial_number TEXT NOT NULL,
  assigned_employee_id TEXT REFERENCES public.employees(id),
  handover_status TEXT NOT NULL DEFAULT 'AVAILABLE',
  due_date TEXT NOT NULL DEFAULT '',
  esign_signed_at TEXT,
  esign_signer_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, asset_code)
);

CREATE TABLE IF NOT EXISTS public.probation_reviews (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  scheduled_date TEXT NOT NULL,
  manager_feedback TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT 'PENDING',
  reviewed_by_user_id TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.generated_letters (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  letter_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body_markdown TEXT NOT NULL,
  issued_by_user_id TEXT NOT NULL,
  issued_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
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

-- Enable Row-Level Security (RLS) on ALL Tenant Tables
DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'subscriptions', 'departments', 'designations', 'work_locations', 'shifts',
    'employees', 'employee_bank_details', 'employee_statutory_details', 'employee_salary_versions',
    'attendance_events', 'attendance_corrections', 'leave_types', 'leave_balances', 'leave_requests',
    'holidays', 'payroll_runs', 'payroll_entries', 'documents', 'document_access_logs',
    'policies', 'policy_acknowledgements', 'assets', 'probation_reviews',
    'generated_letters', 'notifications', 'audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE public.%I NO FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON public.%I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON public.%I
       USING (tenant_id = public.current_tenant_id())
       WITH CHECK (tenant_id = public.current_tenant_id());',
      tbl
    );
  END LOOP;
END $$;

-- Immutability Triggers
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and immutable';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION public.prevent_locked_payroll_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  run_status TEXT;
BEGIN
  SELECT status INTO run_status FROM public.payroll_runs WHERE id = COALESCE(NEW.payroll_run_id, OLD.payroll_run_id);
  IF run_status IN ('LOCKED', 'PAID') THEN
    RAISE EXCEPTION 'Cannot modify payroll_entries for % payroll run without authorized REOPEN', run_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_payroll_entries_lock_guard ON public.payroll_entries;
CREATE TRIGGER trg_payroll_entries_lock_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_entries
FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_payroll_mutation();

-- Private Storage Bucket ("deplorix-vault") + RLS (best-effort policy creation for SQL Editor)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'deplorix-vault',
  'deplorix-vault',
  FALSE,
  5242880,
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'text/plain', 'text/csv']
)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  DROP POLICY IF EXISTS vault_tenant_read ON storage.objects;
  CREATE POLICY vault_tenant_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'deplorix-vault'
    AND (storage.foldername(name))[1] = public.current_tenant_id()
  );

  DROP POLICY IF EXISTS vault_tenant_insert ON storage.objects;
  CREATE POLICY vault_tenant_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'deplorix-vault'
    AND (storage.foldername(name))[1] = public.current_tenant_id()
  );
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping storage.objects policies (not table owner; backend uses SUPABASE_SERVICE_ROLE_KEY).';
END $$;

import { maskBankAccount, maskPan } from "./crypto";

export const ROLES = [
  "PLATFORM_OWNER",
  "SUPER_ADMIN",
  "HR_ADMIN",
  "PAYROLL_ADMIN",
  "MANAGER",
  "EMPLOYEE",
  "FINANCE_APPROVER",
  "AUDITOR",
] as const;

export type Role = (typeof ROLES)[number];

export type Permission =
  | "EMPLOYEE_DIRECTORY_READ"
  | "EMPLOYEE_WRITE"
  | "EMPLOYEE_SALARY_READ"
  | "EMPLOYEE_SALARY_WRITE"
  | "EMPLOYEE_STATUTORY_READ"
  | "EMPLOYEE_STATUTORY_WRITE"
  | "ATTENDANCE_SELF"
  | "ATTENDANCE_TEAM_READ"
  | "ATTENDANCE_ADMIN"
  | "LEAVE_SELF"
  | "LEAVE_APPROVE"
  | "LEAVE_ADMIN"
  | "PAYROLL_READ"
  | "PAYROLL_RUN"
  | "PAYROLL_APPROVE"
  | "PAYROLL_LOCK"
  | "PAYROLL_REOPEN"
  | "PAYROLL_PAYMENT_WRITE"
  | "DOCUMENT_SELF"
  | "DOCUMENT_ADMIN"
  | "POLICY_READ"
  | "POLICY_WRITE"
  | "ASSET_SELF"
  | "ASSET_ADMIN"
  | "PROBATION_REVIEW"
  | "EXPENSE_SELF"
  | "EXPENSE_APPROVE"
  | "HELPDESK_SELF"
  | "HELPDESK_ADMIN"
  | "SETTINGS_ADMIN"
  | "AUDIT_READ"
  | "DPDP_ADMIN"
  | "PLATFORM_MANAGE";

const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  PLATFORM_OWNER: ["PLATFORM_MANAGE"],
  SUPER_ADMIN: [
    "EMPLOYEE_DIRECTORY_READ",
    "EMPLOYEE_WRITE",
    "EMPLOYEE_SALARY_READ",
    "EMPLOYEE_SALARY_WRITE",
    "EMPLOYEE_STATUTORY_READ",
    "EMPLOYEE_STATUTORY_WRITE",
    "ATTENDANCE_SELF",
    "ATTENDANCE_TEAM_READ",
    "ATTENDANCE_ADMIN",
    "LEAVE_SELF",
    "LEAVE_APPROVE",
    "LEAVE_ADMIN",
    "PAYROLL_READ",
    "PAYROLL_RUN",
    "PAYROLL_APPROVE",
    "PAYROLL_LOCK",
    "PAYROLL_REOPEN",
    "PAYROLL_PAYMENT_WRITE",
    "DOCUMENT_SELF",
    "DOCUMENT_ADMIN",
    "POLICY_READ",
    "POLICY_WRITE",
    "ASSET_SELF",
    "ASSET_ADMIN",
    "PROBATION_REVIEW",
    "EXPENSE_SELF",
    "EXPENSE_APPROVE",
    "HELPDESK_SELF",
    "HELPDESK_ADMIN",
    "SETTINGS_ADMIN",
    "AUDIT_READ",
    "DPDP_ADMIN",
  ],
  HR_ADMIN: [
    "EMPLOYEE_DIRECTORY_READ",
    "EMPLOYEE_WRITE",
    "EMPLOYEE_SALARY_READ",
    "EMPLOYEE_STATUTORY_READ",
    "EMPLOYEE_STATUTORY_WRITE",
    "ATTENDANCE_SELF",
    "ATTENDANCE_TEAM_READ",
    "ATTENDANCE_ADMIN",
    "LEAVE_SELF",
    "LEAVE_APPROVE",
    "LEAVE_ADMIN",
    "DOCUMENT_SELF",
    "DOCUMENT_ADMIN",
    "POLICY_READ",
    "POLICY_WRITE",
    "ASSET_SELF",
    "ASSET_ADMIN",
    "PROBATION_REVIEW",
    "EXPENSE_SELF",
    "HELPDESK_SELF",
    "HELPDESK_ADMIN",
    "AUDIT_READ",
    "DPDP_ADMIN",
  ],
  PAYROLL_ADMIN: [
    "EMPLOYEE_DIRECTORY_READ",
    "EMPLOYEE_SALARY_READ",
    "EMPLOYEE_SALARY_WRITE",
    "EMPLOYEE_STATUTORY_READ",
    "ATTENDANCE_SELF",
    "ATTENDANCE_TEAM_READ",
    "LEAVE_SELF",
    "PAYROLL_READ",
    "PAYROLL_RUN",
    "PAYROLL_LOCK",
    "PAYROLL_PAYMENT_WRITE",
    "DOCUMENT_SELF",
    "POLICY_READ",
    "ASSET_SELF",
    "EXPENSE_SELF",
    "HELPDESK_SELF",
    "AUDIT_READ",
  ],
  FINANCE_APPROVER: [
    "EMPLOYEE_DIRECTORY_READ",
    "EMPLOYEE_SALARY_READ",
    "ATTENDANCE_SELF",
    "LEAVE_SELF",
    "PAYROLL_READ",
    "PAYROLL_APPROVE",
    "PAYROLL_PAYMENT_WRITE",
    "DOCUMENT_SELF",
    "POLICY_READ",
    "ASSET_SELF",
    "EXPENSE_SELF",
    "EXPENSE_APPROVE",
    "HELPDESK_SELF",
    "AUDIT_READ",
  ],
  MANAGER: [
    "EMPLOYEE_DIRECTORY_READ",
    "ATTENDANCE_SELF",
    "ATTENDANCE_TEAM_READ",
    "LEAVE_SELF",
    "LEAVE_APPROVE",
    "DOCUMENT_SELF",
    "POLICY_READ",
    "ASSET_SELF",
    "PROBATION_REVIEW",
    "EXPENSE_SELF",
    "EXPENSE_APPROVE",
    "HELPDESK_SELF",
  ],
  EMPLOYEE: [
    "EMPLOYEE_DIRECTORY_READ",
    "ATTENDANCE_SELF",
    "LEAVE_SELF",
    "DOCUMENT_SELF",
    "POLICY_READ",
    "ASSET_SELF",
    "EXPENSE_SELF",
    "HELPDESK_SELF",
  ],
  AUDITOR: [
    "EMPLOYEE_DIRECTORY_READ",
    "EMPLOYEE_SALARY_READ",
    "EMPLOYEE_STATUTORY_READ",
    "ATTENDANCE_TEAM_READ",
    "PAYROLL_READ",
    "POLICY_READ",
    "AUDIT_READ",
  ],
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export interface ViewerContext {
  userId: string;
  role: Role;
  employeeId?: string | null;
}

export interface RawEmployeeRecord {
  id: string;
  tenant_id: string;
  user_id: string | null;
  employee_code: string;
  full_name: string;
  preferred_name: string;
  work_email: string;
  personal_email: string;
  phone: string;
  dob: string;
  gender: string;
  address: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  department_id: string | null;
  department_name?: string;
  designation_id: string | null;
  designation_title?: string;
  manager_employee_id: string | null;
  manager_name?: string;
  work_location_id: string | null;
  location_name?: string;
  shift_id: string | null;
  shift_name?: string;
  shift_start?: string;
  shift_end?: string;
  joining_date: string;
  probation_end_date: string;
  confirmation_date: string;
  employment_type: string;
  lifecycle_status: string;
  avatar_url: string;
  is_active: number;
  bank_account_holder?: string;
  bank_name?: string;
  bank_account_number?: string;
  bank_ifsc_code?: string;
  pan?: string;
  uan_pf?: string;
  esic_number?: string;
  tax_regime?: string;
  kyc_verified?: number;
  annual_ctc_inr?: number;
  monthly_basic_inr?: number;
  monthly_hra_inr?: number;
  monthly_special_inr?: number;
  monthly_conveyance_inr?: number;
}

/**
 * Enforces field-level RBAC before employee records leave the API boundary.
 */
export function sanitizeEmployeeForViewer(emp: RawEmployeeRecord, viewer: ViewerContext) {
  const isSelf = Boolean(viewer.employeeId && viewer.employeeId === emp.id);
  const canReadSalary = isSelf || hasPermission(viewer.role, "EMPLOYEE_SALARY_READ");
  const canReadStatutory = isSelf || hasPermission(viewer.role, "EMPLOYEE_STATUTORY_READ");
  const canReadPersonal = isSelf || hasPermission(viewer.role, "EMPLOYEE_WRITE") || viewer.role === "AUDITOR";

  return {
    id: emp.id,
    employeeCode: emp.employee_code,
    fullName: emp.full_name,
    preferredName: emp.preferred_name,
    workEmail: emp.work_email,
    phone: canReadPersonal ? emp.phone : "",
    personalEmail: canReadPersonal ? emp.personal_email : "",
    dob: canReadPersonal ? emp.dob : "",
    address: canReadPersonal ? emp.address : "",
    emergencyContactName: canReadPersonal ? emp.emergency_contact_name : "",
    emergencyContactPhone: canReadPersonal ? emp.emergency_contact_phone : "",
    departmentId: emp.department_id,
    departmentName: emp.department_name ?? "Unassigned",
    designationId: emp.designation_id,
    designationTitle: emp.designation_title ?? "Team Member",
    managerEmployeeId: emp.manager_employee_id,
    managerName: emp.manager_name ?? "—",
    workLocationId: emp.work_location_id,
    locationName: emp.location_name ?? "Bengaluru HQ",
    shiftId: emp.shift_id,
    shiftName: emp.shift_name ?? "General Shift",
    shiftTiming: emp.shift_start && emp.shift_end ? `${emp.shift_start} - ${emp.shift_end}` : "11:00 - 20:00",
    joiningDate: emp.joining_date,
    probationEndDate: emp.probation_end_date,
    confirmationDate: emp.confirmation_date,
    employmentType: emp.employment_type,
    lifecycleStatus: emp.lifecycle_status,
    avatarUrl: emp.avatar_url,
    isActive: emp.is_active === 1,
    bank: canReadStatutory && emp.bank_account_number
      ? {
          accountHolder: emp.bank_account_holder ?? emp.full_name,
          bankName: emp.bank_name ?? "",
          accountNumberMasked: maskBankAccount(emp.bank_account_number),
          ifscCode: emp.bank_ifsc_code ?? "",
        }
      : null,
    statutory: canReadStatutory
      ? {
          panMasked: emp.pan ? maskPan(emp.pan) : "Not Provided",
          uanPf: emp.uan_pf ?? "",
          esicNumber: emp.esic_number ?? "",
          taxRegime: emp.tax_regime ?? "NEW",
          kycVerified: emp.kyc_verified === 1,
        }
      : null,
    salary: canReadSalary && typeof emp.annual_ctc_inr === "number"
      ? {
          annualCtcInr: emp.annual_ctc_inr,
          monthlyBasicInr: emp.monthly_basic_inr ?? 0,
          monthlyHraInr: emp.monthly_hra_inr ?? 0,
          monthlySpecialInr: emp.monthly_special_inr ?? 0,
          monthlyConveyanceInr: emp.monthly_conveyance_inr ?? 0,
        }
      : null,
  };
}

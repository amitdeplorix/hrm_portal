# DeploriX Flow — Senior Architecture & Security Redesign

## 1. Executive Summary & Redesign Decisions

Based on **DeploriX Flow Master PRD & Brand Kit v1.1** and the four UI reference screens (*Employee Dashboard*, *HR Executive Dashboard*, *Attendance & Time Tracking*, and *Employee Directory*), the following architectural redesigns have been implemented to close release mismatches, multi-tenant leakage risks, and operational gaps:

### 1.1 Architectural Redesigns
1. **Unified Multi-Surface Monolith (Modular Next.js App Router)**
   - **Public Marketing & Pricing Site (`/`)**: Brand-token accurate landing page, live interactive pricing calculator (INR + GST), lead capture forms (`POST /api/public/leads`), and self-serve trial signup (`POST /api/public/signup`) that atomically provisions a tenant, default departments, India holidays, General Shift (`11:00–20:00 IST`), and a setup wizard state.
   - **Customer HRMS Web App (`/app/*`)**: Tenant-isolated HRMS workspace with role-aware navigation rail, global search, live server-backed shift timer, attendance event log, people directory with field-level RBAC, leave & holidays, payroll run state machine, private document vault, policy acknowledgement, onboarding/probation, asset handover e-sign, and DPDP Act 2023 privacy self-service.
   - **Platform Owner Console (`/platform`)**: Separate privilege domain for DeploriX platform staff to manage tenants, plans, seat limits, subscription status, and leads—**without automatic read access to tenant employee PII**. Viewing tenant data requires an explicit, time-limited, customer-approved `support_impersonation_sessions` record with mandatory audit trail.

2. **UI-to-PRD Reconciliation (Resolving v1.0 vs. v1.1 Screen Gaps)**
   - **Thin Release 1 Compliance Pack**: The UI screens display *POSH Policy v2.1 Acknowledgement*, *KYC & PAN Private Vault Review*, *Probation Reviews*, and *Laptop Handover E-Sign*. Rather than shipping dead buttons or removing screen parity, thin functional versions of Policies, Private Document Vault, Probation Reviews, and Asset Handover E-Sign are included in Release 1.
   - **UI Accessibility & Visual Fixes**:
     - Deterministic initials avatar fallback whenever an employee photo is missing or fails to load (fixing the broken avatar image in the reference Directory screen).
     - Distinct semantic pill tone for `On Leave` (`#E0F2FE` / `#0369A1`) so it no longer collides with `Mandatory` lavender (`#E6E2FC` / `#4A3FB0`).
     - Expandable, tooltip-annotated left navigation rail (56px collapsed / 220px expanded) supporting keyboard navigation and WCAG 2.2 AA contrast (`#0E0E12` ink on pastel surfaces).

3. **Event-Sourced Attendance & Strict Payroll State Machine**
   - **Attendance**: Every punch (`CHECK_IN`, `BREAK_START`, `BREAK_END`, `CHECK_OUT`, `APPROVED_REGULARISATION`) is an immutable server-timestamped event with `(tenant_id, employee_id, idempotency_key)` uniqueness and valid transition guards (`NOT_STARTED -> WORKING <-> ON_BREAK -> COMPLETED`). Page refresh or retry never resets timers or creates duplicate punches.
   - **Payroll**: Versioned salary components (`employee_salary_versions`) + strict state machine (`DRAFT -> REVIEW -> APPROVED -> LOCKED -> PAID`, with audited `REOPENED` transition). Locked payroll entries are immutable. Payment tracking (`NOT_INITIATED -> PROCESSING -> PAID`) is decoupled from payroll approval.

---

## 2. Security Architecture (Zero-Trust Multi-Tenancy)

| Threat Vector | Mitigation Implemented |
|---|---|
| **Cross-Tenant Data Leakage (IDOR / BOLA)** | Every tenant table carries `tenant_id`. All data access passes through a centralized `TenantContext` derived exclusively from the verified server session cookie—never from request bodies, query params, or headers. |
| **Platform Staff Snooping Tenant PII** | Platform Owner (`PLATFORM_OWNER`) role can view aggregate counts, plan status, and leads, but is blocked from `/api/app/*` employee PII unless an active, unexpired `support_impersonation_sessions` token approved by a Company Super Admin exists. |
| **Credential & Session Compromise** | Passwords hashed with Node `crypto.scryptSync` (16-byte random salt, N=16384, r=8, p=1) + `crypto.timingSafeEqual`. Session cookies carry opaque 256-bit random tokens whose SHA-256 hash is stored in the `sessions` table (`HttpOnly`, `SameSite=Lax`, `Path=/`). Immediate server-side revocation on logout/deactivation. |
| **Field-Level Data Exposure (Salary / Bank / PAN)** | API response mappers (`sanitizeEmployeeForViewer`) strip or mask `bank_account_number`, `ifsc`, `pan`, and `salary` components unless the caller holds `EMPLOYEE_SALARY_READ` / `EMPLOYEE_STATUTORY_READ` or is viewing their own permitted fields. |
| **Private Document Vault Exposure** | Uploaded/generated documents are stored outside `public/` in `.vault/<tenant_id>/` using UUID filenames and canonical path boundary checks (anti-path-traversal). Downloads require a short-lived HMAC-SHA256 signed token bound to `(document_id, tenant_id, user_id, exp)` verified via `timingSafeEqual`, plus a `document_access_logs` entry. |
| **CSRF & Injection** | State-changing endpoints enforce `Origin`/`Referer` host verification (`assertSameOrigin`), strict `zod` schema validation, and parameterized SQL statements (`node:sqlite` prepared statements). |
| **Brute Force & Abuse** | Sliding-window in-memory + DB-safe rate limiter on `/api/auth/login`, `/api/public/signup`, and `/api/public/leads`. |
| **Browser Hardening** | Global security headers via `next.config.ts`: `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`. |
| **DPDP Act 2023 Compliance** | Consent tracking, immutable `audit_logs` with before/after JSON diffs, and a Data Subject Request workflow (`EXPORT` personal JSON bundle / `ERASURE` anonymization while preserving statutory financial audit integrity). |

---

## 3. RBAC Matrix

| Capability | Employee | Manager | HR Admin | Payroll Admin | Finance Approver | Company Super Admin | Auditor | Platform Owner |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Own Attendance / Leave / Payslips | Yes | Yes | Yes | Yes | Yes | Yes | Own | No |
| Team Attendance & Leave Approve | No | Team | Yes | No | No | Yes | Read | No |
| Directory (Basic Profile) | Yes | Yes | Yes | Yes | Yes | Yes | Yes | No |
| Employee Bank / PAN / KYC Vault | Own | No | Yes | Yes | Read | Yes | Read | No |
| Employee Salary Revisions | Own | No | Read | Yes | Read | Yes | Read | No |
| Run / Lock / Reopen Payroll | No | No | No | Yes | Verify | Approve | Read | No |
| Policies Publish & Ack Tracking | Ack | Ack | Yes | Ack | Ack | Yes | Read | No |
| Audit Logs & DPDP Requests | Own DSR | No | Yes | Payroll | Finance | Yes | Yes | Platform |
| SaaS Tenants / Plans / Leads | No | No | No | No | No | No | No | Yes |

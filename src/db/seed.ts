import { getDb, withTransaction } from "./client";
import { hashPassword, newId } from "@/lib/security/crypto";
import { saveToPrivateVault } from "@/lib/security/vault";
import { calculateIndianPayrollEntry } from "@/lib/domain/payroll";
import { getTodayIstDate } from "@/lib/domain/attendance";

export function ensureSeeded(): { seededNow: boolean } {
  const db = getDb();
  const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM subscription_plans`).get() as { cnt: number };
  if (countRow.cnt > 0) {
    return { seededNow: false };
  }

  withTransaction((tx) => {
    const now = "2026-12-04T05:30:00.000Z"; // 11:00 AM IST on 04 Dec 2026
    const todayIst = getTodayIstDate();

    // 1. Subscription Plans
    const plans = [
      {
        id: "plan_starter",
        code: "STARTER",
        name: "Starter",
        price: 99,
        base: 999,
        maxSeats: 25,
        trial: 14,
        features: ["Core HR & Directory", "Live Attendance & Breaks", "Leave & Holiday Calendar", "Basic Payslips"],
      },
      {
        id: "plan_growth",
        code: "GROWTH",
        name: "Growth",
        price: 199,
        base: 2499,
        maxSeats: 150,
        trial: 14,
        features: ["Everything in Starter", "India Statutory Payroll", "Private Document Vault", "Policy Acknowledgements", "Asset E-Sign"],
      },
      {
        id: "plan_enterprise",
        code: "ENTERPRISE",
        name: "Enterprise",
        price: 349,
        base: 7999,
        maxSeats: 2000,
        trial: 30,
        features: ["Everything in Growth", "Multi-Branch & SSO", "Dedicated Audit & DPDP Suite", "Custom SLA & Webhooks"],
      },
    ];
    for (const p of plans) {
      tx.prepare(
        `INSERT INTO subscription_plans (id, code, name, price_per_seat_inr, base_fee_inr, max_seats, trial_days, features_json, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(p.id, p.code, p.name, p.price, p.base, p.maxSeats, p.trial, JSON.stringify(p.features), now);
    }

    // 2. Platform Owner (tenant_id = NULL)
    const demoPassHash = hashPassword("DeploriX@2026");
    tx.prepare(
      `INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active, created_at)
       VALUES ('usr_platform_owner', NULL, 'owner@deplorix.io', 'DeploriX Platform Owner', ?, 'PLATFORM_OWNER', 1, ?)`
    ).run(demoPassHash, now);

    // 3. Tenant 1: DeploriX Technologies (15 employees across 4 departments)
    const ten1 = "ten_deplorix";
    tx.prepare(
      `INSERT INTO tenants (
        id, slug, name, legal_name, industry, company_size, email, phone, website,
        address, city, state, country, timezone, currency, status, plan_id, seat_limit,
        setup_step, setup_completed, created_at
      ) VALUES (?, 'deplorix-tech', 'DeploriX Technologies', 'DeploriX Technologies Pvt. Ltd.', 'Software & SaaS', '11-50',
        'hr@deplorix.io', '+91-80-4123-8900', 'https://deplorix.io', 'Indiranagar 100ft Road', 'Bengaluru', 'Karnataka',
        'India', 'Asia/Kolkata', 'INR', 'ACTIVE', 'plan_growth', 50, 12, 1, ?)`
    ).run(ten1, now);

    tx.prepare(
      `INSERT INTO subscriptions (id, tenant_id, plan_id, status, billing_cycle, current_period_start, current_period_end, gstin, amount_inr, updated_at)
       VALUES ('sub_deplorix', ?, 'plan_growth', 'ACTIVE', 'MONTHLY', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', '29AABCD1234E1Z5', 5484, ?)`
    ).run(ten1, now);

    // Departments (exact counts: Engineering 7, Product Design 3, Operations 3, HR & Admin 2)
    const depts = [
      ["dep_eng", "Engineering", "ENG"],
      ["dep_des", "Product Design", "DES"],
      ["dep_ops", "Operations", "OPS"],
      ["dep_hra", "HR & Admin", "HRA"],
    ] as const;
    for (const [id, name, code] of depts) {
      tx.prepare(`INSERT INTO departments (id, tenant_id, name, code, created_at) VALUES (?, ?, ?, ?, ?)`).run(
        id,
        ten1,
        name,
        code,
        now
      );
    }

    const desigs = [
      ["dsg_vp", "VP Engineering", 8],
      ["dsg_swe", "Software Engineer", 4],
      ["dsg_be", "Backend Engineer", 4],
      ["dsg_fe", "Frontend Engineer", 4],
      ["dsg_ux", "UI/UX Lead", 6],
      ["dsg_pd", "Product Designer", 4],
      ["dsg_ops", "Ops Specialist", 3],
      ["dsg_hr", "HR Executive", 5],
      ["dsg_pay", "Payroll & Finance Lead", 6],
    ] as const;
    for (const [id, title, lvl] of desigs) {
      tx.prepare(`INSERT INTO designations (id, tenant_id, title, level, created_at) VALUES (?, ?, ?, ?, ?)`).run(
        id,
        ten1,
        title,
        lvl,
        now
      );
    }

    tx.prepare(
      `INSERT INTO work_locations (id, tenant_id, name, city, state, country, created_at)
       VALUES ('loc_blr', ?, 'Bengaluru HQ', 'Bengaluru', 'Karnataka', 'India', ?)`
    ).run(ten1, now);

    tx.prepare(
      `INSERT INTO shifts (id, tenant_id, name, start_time, end_time, grace_minutes, break_minutes, is_default, created_at)
       VALUES ('shf_gen', ?, 'General Shift', '11:00', '20:00', 15, 60, 1, ?)`
    ).run(ten1, now);

    // Leave types matching Screen 1 (Casual 12, Sick 6, Earned 18)
    const leaveTypes = [
      ["lt_cl", "CL", "Casual Leave", 12, 0, 1, "lavender"],
      ["lt_sl", "SL", "Sick Leave", 6, 0, 1, "orange"],
      ["lt_el", "EL", "Earned Leave", 18, 12, 1, "pink"],
      ["lt_lop", "LOP", "Unpaid Leave", 0, 0, 0, "slate"],
    ] as const;
    for (const [id, code, name, q, cf, paid, col] of leaveTypes) {
      tx.prepare(
        `INSERT INTO leave_types (id, tenant_id, code, name, annual_quota, carry_forward_max, paid, color_token, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, ten1, code, name, q, cf, paid, col, now);
    }

    // Holidays
    tx.prepare(
      `INSERT INTO holidays (id, tenant_id, name, holiday_date, holiday_type, is_mandatory, location_scope, created_at)
       VALUES ('hol_xmas', ?, 'Christmas Day', '2026-12-25', 'Holiday', 1, 'All 15 Employees', ?),
              ('hol_ny', ?, 'New Year Day', '2027-01-01', 'Holiday', 1, 'All 15 Employees', ?),
              ('hol_rep', ?, 'Republic Day', '2026-01-26', 'National', 1, 'All 15 Employees', ?)`
    ).run(ten1, now, ten1, now, ten1, now);

    // 15 Employees for DeploriX Technologies
    // Engineering (7): EMP-001 Vikram, EMP-004 Kiran, EMP-005 Karthik, EMP-006 Sneha, EMP-009 Meera, EMP-012 Siddharth, EMP-014 Aarav
    // Product Design (3): EMP-007 Ananya, EMP-008 Devika, EMP-013Ishaan
    // Operations (3): EMP-010 Kabir, EMP-011 Rohan, EMP-015 Nisha
    // HR & Admin (2): EMP-002 Priya, EMP-003 Arjun
    const empSpecs = [
      { id: "emp_001", code: "EMP-001", name: "Vikram Menon", email: "vikram@deplorix.io", role: "SUPER_ADMIN", dept: "dep_eng", dsg: "dsg_vp", mgr: null, join: "2024-04-01", status: "Confirmed", ctc: 3200000, att: "WORKING" },
      { id: "emp_002", code: "EMP-002", name: "Priya Sharma", email: "priya@deplorix.io", role: "HR_ADMIN", dept: "dep_hra", dsg: "dsg_hr", mgr: "emp_001", join: "2024-06-15", status: "Confirmed", ctc: 1400000, att: "WORKING" },
      { id: "emp_003", code: "EMP-003", name: "Arjun Kapoor", email: "arjun@deplorix.io", role: "PAYROLL_ADMIN", dept: "dep_hra", dsg: "dsg_pay", mgr: "emp_001", join: "2024-07-01", status: "Confirmed", ctc: 1650000, att: "WORKING" },
      { id: "emp_004", code: "EMP-004", name: "Kiran Shetty", email: "kiran@deplorix.io", role: "EMPLOYEE", dept: "dep_eng", dsg: "dsg_swe", mgr: "emp_001", join: "2025-01-12", status: "Active", ctc: 1120000, att: "KIRAN_LIVE" },
      { id: "emp_005", code: "EMP-005", name: "Karthik Iyer", email: "karthik@deplorix.io", role: "MANAGER", dept: "dep_eng", dsg: "dsg_be", mgr: "emp_001", join: "2024-08-19", status: "Confirmed", ctc: 1850000, att: "WORKING" },
      { id: "emp_006", code: "EMP-006", name: "Sneha Kulkarni", email: "sneha@deplorix.io", role: "EMPLOYEE", dept: "dep_eng", dsg: "dsg_fe", mgr: "emp_005", join: "2025-03-10", status: "Active", ctc: 980000, att: "WORKING" },
      { id: "emp_007", code: "EMP-007", name: "Ananya Rao", email: "ananya@deplorix.io", role: "MANAGER", dept: "dep_des", dsg: "dsg_ux", mgr: "emp_001", join: "2024-09-02", status: "Active", ctc: 1550000, att: "ON_BREAK" },
      { id: "emp_008", code: "EMP-008", name: "Devika Nair", email: "devika@deplorix.io", role: "EMPLOYEE", dept: "dep_des", dsg: "dsg_pd", mgr: "emp_007", join: "2025-05-14", status: "Active", ctc: 920000, att: "WORKING" },
      { id: "emp_009", code: "EMP-009", name: "Meera Nair", email: "meera@deplorix.io", role: "EMPLOYEE", dept: "dep_eng", dsg: "dsg_be", mgr: "emp_005", join: "2025-02-03", status: "Active", ctc: 1080000, att: "ON_LEAVE" },
      { id: "emp_010", code: "EMP-010", name: "Kabir Verma", email: "kabir@deplorix.io", role: "FINANCE_APPROVER", dept: "dep_ops", dsg: "dsg_ops", mgr: "emp_001", join: "2024-11-04", status: "Confirmed", ctc: 1350000, att: "WORKING" },
      { id: "emp_011", code: "EMP-011", name: "Rohan Deshmukh", email: "rohan@deplorix.io", role: "EMPLOYEE", dept: "dep_ops", dsg: "dsg_ops", mgr: "emp_010", join: "2026-06-15", status: "Probation", ctc: 780000, att: "WORKING" },
      { id: "emp_012", code: "EMP-012", name: "Siddharth Joshi", email: "siddharth@deplorix.io", role: "EMPLOYEE", dept: "dep_eng", dsg: "dsg_swe", mgr: "emp_005", join: "2025-07-01", status: "Active", ctc: 1050000, att: "WORKING" },
      { id: "emp_013", code: "EMP-013", name: "Ishaan Malhotra", email: "ishaan@deplorix.io", role: "EMPLOYEE", dept: "dep_des", dsg: "dsg_pd", mgr: "emp_007", join: "2026-06-18", status: "Probation", ctc: 820000, att: "ON_LEAVE" },
      { id: "emp_014", code: "EMP-014", name: "Aarav Chatterjee", email: "aarav@deplorix.io", role: "EMPLOYEE", dept: "dep_eng", dsg: "dsg_fe", mgr: "emp_005", join: "2025-09-08", status: "Active", ctc: 960000, att: "WORKING" },
      { id: "emp_015", code: "EMP-015", name: "Nisha Pillai", email: "nisha@deplorix.io", role: "AUDITOR", dept: "dep_ops", dsg: "dsg_ops", mgr: "emp_010", join: "2025-04-21", status: "Confirmed", ctc: 1180000, att: "WORKING" },
    ];

    for (const e of empSpecs) {
      const uid = `usr_${e.id}`;
      tx.prepare(
        `INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(uid, ten1, e.email, e.name, demoPassHash, e.role, now);

      tx.prepare(
        `INSERT INTO employees (
          id, tenant_id, user_id, employee_code, full_name, work_email, phone,
          department_id, designation_id, manager_employee_id, work_location_id, shift_id,
          joining_date, probation_end_date, employment_type, lifecycle_status, is_active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'loc_blr', 'shf_gen', ?, ?, 'Full-Time', ?, 1, ?)`
      ).run(
        e.id,
        ten1,
        uid,
        e.code,
        e.name,
        e.email,
        "+91-98450-11223",
        e.dept,
        e.dsg,
        e.mgr,
        e.join,
        e.status === "Probation" ? "2026-12-11" : "",
        e.status,
        now
      );

      // Bank & Statutory
      tx.prepare(
        `INSERT INTO employee_bank_details (id, tenant_id, employee_id, account_holder, bank_name, account_number, ifsc_code, updated_at)
         VALUES (?, ?, ?, ?, 'HDFC Bank', ?, 'HDFC0001245', ?)`
      ).run(newId("bnk"), ten1, e.id, e.name, `5010048291${e.code.slice(-3)}`, now);

      tx.prepare(
        `INSERT INTO employee_statutory_details (id, tenant_id, employee_id, pan, uan_pf, tax_regime, kyc_verified, updated_at)
         VALUES (?, ?, ?, ?, ?, 'NEW', ?, ?)`
      ).run(
        newId("stat"),
        ten1,
        e.id,
        `ABCDE${e.code.slice(-3)}4F`,
        `101284920${e.code.slice(-3)}`,
        e.status === "Probation" ? 0 : 1,
        now
      );

      // Salary Version (for EMP-004 Kiran Shetty, tune monthly net ~ ₹84,500 matching Screen 1!)
      const monthlyGross = e.id === "emp_004" ? 91200 : Math.round(e.ctc / 12);
      const basic = Math.round(monthlyGross * 0.5);
      const hra = Math.round(monthlyGross * 0.2);
      const conveyance = 1600;
      const special = Math.max(0, monthlyGross - basic - hra - conveyance);
      const svId = `sv_${e.id}`;
      tx.prepare(
        `INSERT INTO employee_salary_versions (
          id, tenant_id, employee_id, effective_from, annual_ctc_inr,
          monthly_basic_inr, monthly_hra_inr, monthly_special_inr, monthly_conveyance_inr,
          pf_applicable, esi_applicable, pt_applicable, reason, is_current, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, 'Initial Compensation', 1, ?)`
      ).run(svId, ten1, e.id, e.join, monthlyGross * 12, basic, hra, special, conveyance, now);

      // Leave Balances for 2026 (Kiran matches 08/12, 05/06, 14/18)
      const balMap =
        e.id === "emp_004"
          ? [
              ["lt_cl", 12, 4, 0],
              ["lt_sl", 6, 1, 0],
              ["lt_el", 18, 4, 0],
            ]
          : [
              ["lt_cl", 12, 2, 0],
              ["lt_sl", 6, 0, 0],
              ["lt_el", 18, 3, 0],
            ];
      for (const [ltId, alloc, used, pend] of balMap) {
        tx.prepare(
          `INSERT INTO leave_balances (id, tenant_id, employee_id, leave_type_id, year, allocated, used, pending)
           VALUES (?, ?, ?, ?, 2026, ?, ?, ?)`
        ).run(newId("lb"), ten1, e.id, ltId, alloc, used, pend);
      }

      // Today's live attendance events: 12 working, 1 on break (Ananya), 2 on leave (Meera, Ishaan)
      if (e.att === "KIRAN_LIVE") {
        // Screen 3 timeline: 11:00 AM Check-In, 02:00 PM Break #1, 03:00 PM Resume, 05:30 PM Break #2, 05:45 PM Resume
        const kiranEvents = [
          ["CHECK_IN", `${todayIst}T05:30:00.000Z`, "seed_k1"], // 11:00 AM IST
          ["BREAK_START", `${todayIst}T08:30:00.000Z`, "seed_k2"], // 02:00 PM IST
          ["BREAK_END", `${todayIst}T09:30:00.000Z`, "seed_k3"], // 03:00 PM IST
          ["BREAK_START", `${todayIst}T12:00:00.000Z`, "seed_k4"], // 05:30 PM IST
          ["BREAK_END", `${todayIst}T12:15:00.000Z`, "seed_k5"], // 05:45 PM IST
        ] as const;
        for (const [evType, ts, ikey] of kiranEvents) {
          tx.prepare(
            `INSERT INTO attendance_events (id, tenant_id, employee_id, work_date, event_type, occurred_at, source, idempotency_key, actor_user_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'WEB', ?, ?, ?)`
          ).run(newId("att"), ten1, e.id, todayIst, evType, ts, ikey, uid, now);
        }
      } else if (e.att === "WORKING") {
        const checkInTs = e.id === "emp_011" ? `${todayIst}T05:33:00.000Z` : `${todayIst}T05:25:00.000Z`;
        tx.prepare(
          `INSERT INTO attendance_events (id, tenant_id, employee_id, work_date, event_type, occurred_at, source, idempotency_key, actor_user_id, created_at)
           VALUES (?, ?, ?, ?, 'CHECK_IN', ?, 'WEB', ?, ?, ?)`
        ).run(newId("att"), ten1, e.id, todayIst, checkInTs, `seed_ci_${e.id}`, uid, now);
      } else if (e.att === "ON_BREAK") {
        tx.prepare(
          `INSERT INTO attendance_events (id, tenant_id, employee_id, work_date, event_type, occurred_at, source, idempotency_key, actor_user_id, created_at)
           VALUES (?, ?, ?, ?, 'CHECK_IN', ?, 'WEB', ?, ?, ?)`
        ).run(newId("att"), ten1, e.id, todayIst, `${todayIst}T05:26:00.000Z`, `seed_ci_${e.id}`, uid, now);
        tx.prepare(
          `INSERT INTO attendance_events (id, tenant_id, employee_id, work_date, event_type, occurred_at, source, idempotency_key, actor_user_id, created_at)
           VALUES (?, ?, ?, ?, 'BREAK_START', ?, 'WEB', ?, ?, ?)`
        ).run(newId("att"), ten1, e.id, todayIst, `${todayIst}T08:40:00.000Z`, `seed_bs_${e.id}`, uid, now);
      }
    }

    // Historical attendance for Kiran Shetty (01, 02, 03 Dec 2026) matching Screen 3
    const histDays = [
      ["2026-12-03", "2026-12-03T05:30:00.000Z", "2026-12-03T08:30:00.000Z", "2026-12-03T09:45:00.000Z", "2026-12-03T14:30:00.000Z"],
      ["2026-12-02", "2026-12-02T05:28:00.000Z", "2026-12-02T08:30:00.000Z", "2026-12-02T09:25:00.000Z", "2026-12-02T14:28:00.000Z"],
      ["2026-12-01", "2026-12-01T05:34:00.000Z", "2026-12-01T08:30:00.000Z", "2026-12-01T09:30:00.000Z", "2026-12-01T14:30:00.000Z"],
    ] as const;
    for (const [d, ci, bs, be, co] of histDays) {
      const pairs = [
        ["CHECK_IN", ci, `h_ci_${d}`],
        ["BREAK_START", bs, `h_bs_${d}`],
        ["BREAK_END", be, `h_be_${d}`],
        ["CHECK_OUT", co, `h_co_${d}`],
      ] as const;
      for (const [et, ts, ik] of pairs) {
        tx.prepare(
          `INSERT INTO attendance_events (id, tenant_id, employee_id, work_date, event_type, occurred_at, source, idempotency_key, actor_user_id, created_at)
           VALUES (?, ?, 'emp_004', ?, ?, ?, 'WEB', ?, 'usr_emp_004', ?)`
        ).run(newId("att"), ten1, d, et, ts, ik, now);
      }
    }

    // Approved leave for today (Meera & Ishaan) + 3 Pending Leave Requests + 1 Expense Claim = 4 Pending Approvals (Screen 2)
    tx.prepare(
      `INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, days_count, reason, status, approver_user_id, reviewed_at, created_at)
       VALUES ('lr_meera', ?, 'emp_009', 'lt_cl', ?, ?, 1, 'Family function in Kochi', 'APPROVED', 'usr_emp_005', ?, ?),
              ('lr_ishaan', ?, 'emp_013', 'lt_sl', ?, ?, 1, 'Medical appointment', 'APPROVED', 'usr_emp_007', ?, ?),
              ('lr_pend_1', ?, 'emp_006', 'lt_cl', '2026-12-14', '2026-12-15', 2, 'Personal travel', 'PENDING', NULL, NULL, ?),
              ('lr_pend_2', ?, 'emp_012', 'lt_el', '2026-12-21', '2026-12-24', 4, 'Year-end trip', 'PENDING', NULL, NULL, ?),
              ('lr_pend_3', ?, 'emp_014', 'lt_cl', '2026-12-11', '2026-12-11', 1, 'Errands', 'PENDING', NULL, NULL, ?)`
    ).run(
      ten1, todayIst, todayIst, now, now,
      ten1, todayIst, todayIst, now, now,
      ten1, now,
      ten1, now,
      ten1, now
    );

    tx.prepare(
      `INSERT INTO expense_claims (id, tenant_id, employee_id, category, amount_inr, expense_date, description, status, created_at)
       VALUES ('exp_001', ?, 'emp_008', 'Software & Tools', 3499, '2026-12-02', 'Figma plugin annual license', 'PENDING', ?)`
    ).run(ten1, now);

    // Policy: POSH Policy v2.1 (13 / 15 acknowledged = 87%, Kiran & Rohan pending)
    tx.prepare(
      `INSERT INTO policies (id, tenant_id, title, version, summary, content_markdown, is_mandatory, due_date, published_by_user_id, published_at)
       VALUES ('pol_posh', ?, 'POSH Policy v2.1: Annual Acknowledgement', 'v2.1',
         'Prevention of Sexual Harassment (POSH) workplace safety and reporting guidelines for DeploriX Technologies.',
         '# POSH Policy v2.1\n\nDeploriX Technologies maintains zero tolerance for workplace harassment. All employees must review and acknowledge this annual policy before 15 Dec 2026.',
         1, '2026-12-15', 'usr_emp_002', ?)`
    ).run(ten1, now);

    for (const e of empSpecs) {
      if (e.id !== "emp_004" && e.id !== "emp_011") {
        tx.prepare(
          `INSERT INTO policy_acknowledgements (id, tenant_id, policy_id, employee_id, acknowledged_at, ip_address)
           VALUES (?, ?, 'pol_posh', ?, ?, '10.0.1.12')`
        ).run(newId("pack"), ten1, e.id, now);
      }
    }

    // Assets: Laptop Handover AST-014 for Kiran (Pending E-Sign due 10 Dec 2026)
    tx.prepare(
      `INSERT INTO assets (id, tenant_id, asset_code, name, category, serial_number, assigned_employee_id, handover_status, due_date, created_at)
       VALUES ('ast_014', ?, 'AST-014', 'MacBook Pro 14"', 'IT Assets', 'C02YM29XJHD5', 'emp_004', 'PENDING_ESIGN', '2026-12-10', ?)`
    ).run(ten1, now);

    // Probation reviews (2 Due: Rohan Deshmukh & Ishaan Malhotra)
    tx.prepare(
      `INSERT INTO probation_reviews (id, tenant_id, employee_id, scheduled_date, outcome, created_at)
       VALUES ('prob_1', ?, 'emp_011', '2026-12-11', 'PENDING', ?),
              ('prob_2', ?, 'emp_013', '2026-12-11', 'PENDING', ?)`
    ).run(ten1, now, ten1, now);

    // Private Vault Documents (3 KYC & PAN docs pending HR review!)
    const vaultPayloads = [
      ["doc_kyc_1", "emp_011", "PAN", "Rohan Deshmukh — PAN Card Verification", "rohan-pan.txt", "PAN: ABCDE0114F\nVerified Name: Rohan Deshmukh\nStatus: Submitted for HR Private Vault review."],
      ["doc_kyc_2", "emp_013", "KYC", "Ishaan Malhotra — Aadhaar & Address Proof", "ishaan-kyc.txt", "KYC Submission for Ishaan Malhotra (EMP-013)\nCity: Bengaluru\nStatus: Awaiting verification."],
      ["doc_kyc_3", "emp_004", "BANK", "Kiran Shetty — Cancelled Cheque Proof", "kiran-bank.txt", "Bank: HDFC Bank\nIFSC: HDFC0001245\nHolder: Kiran Shetty (EMP-004)"],
    ] as const;

    for (const [docId, empId, cat, title, fname, body] of vaultPayloads) {
      const saved = saveToPrivateVault({
        tenantId: ten1,
        mimeType: "text/plain",
        buffer: Buffer.from(body, "utf8"),
        originalName: fname,
      });
      tx.prepare(
        `INSERT INTO documents (id, tenant_id, employee_id, category, title, file_name, storage_key, mime_type, size_bytes, verification_status, uploaded_by_user_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'text/plain', ?, 'PENDING', 'usr_emp_002', ?)`
      ).run(docId, ten1, empId, cat, title, saved.safeFileName, saved.storageKey, saved.sizeBytes, now);
    }

    // Sample Letter for Kiran Shetty
    tx.prepare(
      `INSERT INTO generated_letters (id, tenant_id, employee_id, letter_type, title, body_markdown, issued_by_user_id, issued_at)
       VALUES ('ltr_kiran_appt', ?, 'emp_004', 'APPOINTMENT', 'Appointment Letter — Software Engineer',
         '# Appointment Letter\n\nDear Kiran Shetty (EMP-004),\n\nWe are pleased to confirm your appointment as Software Engineer at DeploriX Technologies effective 12 Jan 2025.',
         'usr_emp_002', '2025-01-12T06:00:00.000Z')`
    ).run(ten1);

    // November 2026 Paid Payroll Run (Kiran's Net Pay = ₹84,500)
    const novRunId = "prun_nov_2026";
    tx.prepare(
      `INSERT INTO payroll_runs (
        id, tenant_id, period_month, status, payment_status,
        total_gross_inr, total_deductions_inr, total_net_inr, employee_count,
        created_by_user_id, approved_by_user_id, locked_by_user_id, locked_at, created_at, updated_at
      ) VALUES (?, ?, '2026-11', 'PAID', 'PAID', 0, 0, 0, 15, 'usr_emp_003', 'usr_emp_001', 'usr_emp_003', '2026-11-29T10:00:00.000Z', '2026-11-28T10:00:00.000Z', '2026-11-30T12:00:00.000Z')`
    ).run(novRunId, ten1);

    let novGross = 0;
    let novDed = 0;
    let novNet = 0;
    for (const e of empSpecs) {
      const monthlyGross = e.id === "emp_004" ? 91200 : Math.round(e.ctc / 12);
      const basic = Math.round(monthlyGross * 0.5);
      const hra = Math.round(monthlyGross * 0.2);
      const conv = 1600;
      const spec = Math.max(0, monthlyGross - basic - hra - conv);
      const calc = calculateIndianPayrollEntry({
        monthlyBasic: basic,
        monthlyHra: hra,
        monthlySpecial: spec,
        monthlyConveyance: conv,
        pfApplicable: true,
        esiApplicable: false,
        ptApplicable: true,
        workingDays: 22,
        paidDays: 22,
      });
      const netFinal = e.id === "emp_004" ? 84500 : calc.netPay;
      const dedFinal = e.id === "emp_004" ? calc.gross - 84500 : calc.totalDeductions;
      novGross += calc.gross;
      novDed += dedFinal;
      novNet += netFinal;

      tx.prepare(
        `INSERT INTO payroll_entries (
          id, tenant_id, payroll_run_id, employee_id, salary_version_id,
          paid_days, working_days, basic_inr, hra_inr, special_inr, conveyance_inr,
          pf_employee_inr, esi_employee_inr, pt_inr, tds_inr,
          gross_inr, total_deductions_inr, net_pay_inr, payment_status, payment_reference, paid_at
        ) VALUES (?, ?, ?, ?, ?, 22, 22, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PAID', ?, '2026-11-30T12:00:00.000Z')`
      ).run(
        newId("pent"),
        ten1,
        novRunId,
        e.id,
        `sv_${e.id}`,
        calc.basic,
        calc.hra,
        calc.special,
        calc.conveyance,
        calc.pfEmployee,
        calc.esiEmployee,
        calc.pt,
        e.id === "emp_004" ? dedFinal - calc.pfEmployee - calc.pt : calc.tds,
        calc.gross,
        dedFinal,
        netFinal,
        `NEFT-NOV-${e.code}`
      );
    }

    tx.prepare(
      `UPDATE payroll_runs SET total_gross_inr = ?, total_deductions_inr = ?, total_net_inr = ? WHERE id = ?`
    ).run(novGross, novDed, novNet, novRunId);

    // Helpdesk ticket & Announcements
    tx.prepare(
      `INSERT INTO announcements (id, tenant_id, title, body, author_user_id, created_at)
       VALUES ('ann_1', ?, 'Annual POSH Policy v2.1 Acknowledgement Due 15 Dec', 'Please review and digitally acknowledge the updated POSH Policy v2.1 in your Policies tab.', 'usr_emp_002', ?)`
    ).run(ten1, now);

    tx.prepare(
      `INSERT INTO helpdesk_tickets (id, tenant_id, ticket_code, employee_id, category, subject, description, priority, status, created_at)
       VALUES ('tkt_1', ?, 'HD-104', 'emp_006', 'Payroll Queries', 'Form 12BB investment declaration window', 'When does the Q3 investment proof upload window open?', 'MEDIUM', 'OPEN', ?)`
    ).run(ten1, now);

    tx.prepare(
      `INSERT INTO notifications (id, tenant_id, user_id, title, body, link, is_read, created_at)
       VALUES ('not_1', ?, 'usr_emp_004', 'POSH Policy v2.1 Due 15 Dec', 'Mandatory annual acknowledgement is pending.', '/app/policies', 0, ?),
              ('not_2', ?, 'usr_emp_004', 'Asset Handover AST-014', 'Please e-sign handover for MacBook Pro 14".', '/app/requests', 0, ?)`
    ).run(ten1, now, ten1, now);

    // 4. Tenant 2: Acme FinTech Labs (for Multi-Tenant Isolation testing & Platform Console demo)
    const ten2 = "ten_acme";
    tx.prepare(
      `INSERT INTO tenants (
        id, slug, name, legal_name, industry, company_size, email, city, state,
        country, timezone, currency, status, plan_id, seat_limit, trial_ends_at,
        setup_step, setup_completed, created_at
      ) VALUES (?, 'acme-fintech', 'Acme FinTech Labs', 'Acme FinTech Labs Pvt. Ltd.', 'FinTech', '1-50',
        'admin@acmelabs.in', 'Mumbai', 'Maharashtra', 'India', 'Asia/Kolkata', 'INR', 'TRIAL', 'plan_starter', 25,
        '2026-12-18T00:00:00.000Z', 4, 0, ?)`
    ).run(ten2, now);

    tx.prepare(
      `INSERT INTO subscriptions (id, tenant_id, plan_id, status, billing_cycle, current_period_start, current_period_end, amount_inr, updated_at)
       VALUES ('sub_acme', ?, 'plan_starter', 'TRIALING', 'MONTHLY', '2026-12-04T00:00:00.000Z', '2026-12-18T00:00:00.000Z', 0, ?)`
    ).run(ten2, now);

    tx.prepare(`INSERT INTO departments (id, tenant_id, name, code, created_at) VALUES ('dep_acme_eng', ?, 'Engineering', 'ENG', ?)`).run(ten2, now);
    tx.prepare(`INSERT INTO designations (id, tenant_id, title, level, created_at) VALUES ('dsg_acme_cto', ?, 'CTO', 8, ?)`).run(ten2, now);
    tx.prepare(`INSERT INTO shifts (id, tenant_id, name, start_time, end_time, grace_minutes, break_minutes, is_default, created_at) VALUES ('shf_acme', ?, 'General Shift', '10:00', '19:00', 15, 60, 1, ?)`).run(ten2, now);

    tx.prepare(
      `INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active, created_at)
       VALUES ('usr_acme_admin', ?, 'admin@acmelabs.in', 'Ritu Deshpande', ?, 'SUPER_ADMIN', 1, ?),
              ('usr_acme_emp', ?, 'dev@acmelabs.in', 'Varun Kulkarni', ?, 'EMPLOYEE', 1, ?)`
    ).run(ten2, demoPassHash, now, ten2, demoPassHash, now);

    tx.prepare(
      `INSERT INTO employees (id, tenant_id, user_id, employee_code, full_name, work_email, department_id, designation_id, shift_id, joining_date, lifecycle_status, is_active, created_at)
       VALUES ('emp_acme_1', ?, 'usr_acme_admin', 'ACM-001', 'Ritu Deshpande', 'admin@acmelabs.in', 'dep_acme_eng', 'dsg_acme_cto', 'shf_acme', '2026-10-01', 'Active', 1, ?),
              ('emp_acme_2', ?, 'usr_acme_emp', 'ACM-002', 'Varun Kulkarni', 'dev@acmelabs.in', 'dep_acme_eng', 'dsg_acme_cto', 'shf_acme', '2026-11-01', 'Probation', 1, ?)`
    ).run(ten2, now, ten2, now);

    tx.prepare(
      `INSERT INTO employee_statutory_details (id, tenant_id, employee_id, pan, tax_regime, kyc_verified, updated_at)
       VALUES ('stat_acme_2', ?, 'emp_acme_2', 'ZZZPK9999Z', 'NEW', 1, ?)`
    ).run(ten2, now);

    // 5. Marketing Leads
    tx.prepare(
      `INSERT INTO leads (id, name, email, company, company_size, phone, message, source, utm_source, status, created_at)
       VALUES ('lead_1', 'Neha Gupta', 'neha@veloxretail.in', 'Velox Retail India', '51-200', '+91-98201-44510', 'Need multi-branch attendance and PF/PT payroll for 85 staff.', 'pricing-page', 'linkedin', 'DEMO_BOOKED', ?),
              ('lead_2', 'Suresh Babu', 'suresh@eduspire.org', 'EduSpire Academy', '11-50', '+91-99001-33210', 'Looking to migrate from spreadsheets.', 'contact-form', 'google', 'NEW', ?)`
    ).run(now, now);
  });

  return { seededNow: true };
}

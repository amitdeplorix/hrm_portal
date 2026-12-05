"use client";

import React from "react";
import { Upload, UserPlus, Lock } from "lucide-react";
import { EmployeeAvatar, formatInr, StatusPill, statusToTone } from "@/components/BrandPrimitives";

interface DirectoryEmployee {
  id: string;
  employeeCode: string;
  fullName: string;
  workEmail: string;
  departmentId: string | null;
  departmentName: string;
  designationTitle: string;
  managerName: string;
  joiningDate: string;
  shiftTiming: string;
  employmentType: string;
  lifecycleStatus: string;
  avatarUrl: string;
  bank: { bankName: string; accountNumberMasked: string; ifscCode: string } | null;
  statutory: { panMasked: string; uanPf: string; taxRegime: string; kycVerified: boolean } | null;
  salary: {
    annualCtcInr: number;
    monthlyBasicInr: number;
    monthlyHraInr: number;
    monthlySpecialInr: number;
    monthlyConveyanceInr: number;
  } | null;
}

interface DepartmentItem {
  id: string;
  name: string;
  code: string;
  employee_count: number;
}

interface EmployeeDetailExtra {
  documents: Array<{
    id: string;
    category: string;
    title: string;
    verificationStatus: string;
    downloadUrl: string;
  }>;
  letters: Array<{ id: string; letter_type: string; title: string; issued_at: string }>;
}

export default function PeopleDirectoryPage() {
  const [employees, setEmployees] = React.useState<DirectoryEmployee[]>([]);
  const [departments, setDepartments] = React.useState<DepartmentItem[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [canManageEmployees, setCanManageEmployees] = React.useState(false);
  const [deptFilter, setDeptFilter] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string>("");
  const [activeTab, setActiveTab] = React.useState<"Overview" | "Documents" | "Salary" | "Letters">("Overview");
  const [detailExtra, setDetailExtra] = React.useState<EmployeeDetailExtra | null>(null);
  const [showAdd, setShowAdd] = React.useState(false);
  const [showCsv, setShowCsv] = React.useState(false);
  const [showCredsModal, setShowCredsModal] = React.useState(false);
  const [credsForm, setCredsForm] = React.useState({ employeeCode: "", workEmail: "", newPassword: "" });
  const [msg, setMsg] = React.useState("");
  const [err, setErr] = React.useState("");

  const [newEmp, setNewEmp] = React.useState({
    fullName: "",
    workEmail: "",
    employeeCode: "",
    password: "",
    departmentId: "",
    role: "EMPLOYEE" as "EMPLOYEE" | "HR_ADMIN",
    designationTitle: "Software Engineer",
    joiningDate: "2026-12-04",
    annualCtcInr: 1000000,
    lifecycleStatus: "Active" as const,
  });

  const [csvText, setCsvText] = React.useState(
    "fullName,workEmail,department,designation,joiningDate,annualCtcInr\nRavi Verma,ravi@deplorix.io,Engineering,QA Engineer,2026-12-04,950000"
  );
  const [csvPreview, setCsvPreview] = React.useState<{
    validCount: number;
    errorCount: number;
    errors: Array<{ lineNumber: number; error: string }>;
  } | null>(null);

  async function loadDirectory() {
    const params = new URLSearchParams();
    if (deptFilter) params.set("departmentId", deptFilter);
    if (search.trim()) params.set("search", search.trim());
    const res = await fetch(`/api/app/employees?${params.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as {
        totalCount: number;
        canManageEmployees: boolean;
        departments: DepartmentItem[];
        employees: DirectoryEmployee[];
      };
      setTotalCount(json.totalCount);
      setCanManageEmployees(Boolean(json.canManageEmployees));
      setDepartments(json.departments);
      setEmployees(json.employees);
      if (!selectedId && json.employees[0]) {
        setSelectedId(json.employees[0].id);
      }
    }
  }

  React.useEffect(() => {
    void loadDirectory();
  }, [deptFilter, search]);

  React.useEffect(() => {
    if (!selectedId) return;
    (async () => {
      const res = await fetch(`/api/app/employees/${selectedId}`, { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as EmployeeDetailExtra;
        setDetailExtra({ documents: json.documents, letters: json.letters });
      }
    })();
  }, [selectedId]);

  async function handleAddEmployee(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    const payload = {
      ...newEmp,
      employeeCode: newEmp.employeeCode.trim() || undefined,
      password: newEmp.password.trim() || undefined,
      departmentId: newEmp.departmentId || undefined,
    };
    const res = await fetch("/api/app/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: string; employeeCode?: string };
    if (!res.ok) {
      setErr(json.error ?? "Failed to add employee");
    } else {
      setShowAdd(false);
      setNewEmp({
        fullName: "",
        workEmail: "",
        employeeCode: "",
        password: "",
        departmentId: "",
        role: "EMPLOYEE",
        designationTitle: "Software Engineer",
        joiningDate: "2026-12-04",
        annualCtcInr: 1000000,
        lifecycleStatus: "Active",
      });
      setMsg(`Added employee ${json.employeeCode}. They can sign in with their email or ${json.employeeCode}.`);
      await loadDirectory();
    }
  }

  async function handleUpdateCredentials(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setErr("");
    setMsg("");
    const res = await fetch(`/api/app/employees/${selected.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        employeeCode: credsForm.employeeCode.trim() || undefined,
        workEmail: credsForm.workEmail.trim() || undefined,
        newPassword: credsForm.newPassword.trim() || undefined,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErr(json.error ?? "Failed to update credentials");
    } else {
      setShowCredsModal(false);
      setCredsForm({ employeeCode: "", workEmail: "", newPassword: "" });
      setMsg(`Updated login credentials for ${selected.fullName}.`);
      await loadDirectory();
    }
  }

  async function runCsvCheck(dryRun: boolean) {
    setErr("");
    setMsg("");
    const res = await fetch("/api/app/employees/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csvText, dryRun }),
    });
    const json = (await res.json()) as {
      error?: string;
      validCount?: number;
      errorCount?: number;
      errors?: Array<{ lineNumber: number; error: string }>;
      importedCount?: number;
    };
    if (!res.ok) {
      setErr(json.error ?? "CSV check failed");
      if (json.errors) setCsvPreview({ validCount: 0, errorCount: json.errorCount ?? 0, errors: json.errors });
      return;
    }
    if (dryRun) {
      setCsvPreview({
        validCount: json.validCount ?? 0,
        errorCount: json.errorCount ?? 0,
        errors: json.errors ?? [],
      });
    } else {
      setShowCsv(false);
      setCsvPreview(null);
      setMsg(`Imported ${json.importedCount} employees successfully.`);
      await loadDirectory();
    }
  }

  const selected = employees.find((e) => e.id === selectedId) ?? employees[0] ?? null;

  return (
    <div className="pt-3 space-y-5">
      {msg && (
        <div className="rounded-2xl bg-[#D3F6E0] text-[#1E7A47] px-4 py-2.5 text-xs font-medium">{msg}</div>
      )}
      {err && (
        <div className="rounded-2xl bg-[#FFE0E6] text-[#B3261E] px-4 py-2.5 text-xs font-medium">{err}</div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">People Directory</h1>
          <p className="text-xs text-[#6B6B7B] mt-0.5">
            {totalCount} Employees across {departments.length} departments
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, ID, email..."
            className="rounded-full bg-white border border-[#E4E4EC] px-4 py-2 text-xs w-56 focus:outline-none focus:border-[#0E0E12]"
          />
          {canManageEmployees && (
            <>
              <button
                type="button"
                onClick={() => setShowCsv(true)}
                className="rounded-full bg-white border border-[#E4E4EC] px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#E6E2FC]"
              >
                <Upload className="w-3.5 h-3.5" /> Import CSV
              </button>
              <button
                type="button"
                onClick={() => setShowAdd(true)}
                className="rounded-full bg-[#0E0E12] text-white px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add Employee
              </button>
            </>
          )}
        </div>
      </div>

      {/* Department Filter Chips */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setDeptFilter("")}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
            deptFilter === "" ? "bg-[#0E0E12] text-white" : "bg-white border border-[#E4E4EC] text-[#6B6B7B]"
          }`}
        >
          All ({totalCount})
        </button>
        {departments.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setDeptFilter(d.id)}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              deptFilter === d.id ? "bg-[#0E0E12] text-white" : "bg-white border border-[#E4E4EC] text-[#6B6B7B]"
            }`}
          >
            {d.name} ({d.employee_count})
          </button>
        ))}
      </div>

      {/* Directory Table + Right Detail Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] gap-5 items-start">
        <div className="bg-white rounded-[20px] border border-[#E4E4EC] p-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[#6B6B7B] border-b border-[#E4E4EC]">
                <th className="py-2.5 text-left font-medium">Employee</th>
                <th className="py-2.5 text-left font-medium">ID</th>
                <th className="py-2.5 text-left font-medium">Department</th>
                <th className="py-2.5 text-left font-medium">Designation</th>
                <th className="py-2.5 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => {
                const isSelected = selected?.id === emp.id;
                return (
                  <tr
                    key={emp.id}
                    onClick={() => setSelectedId(emp.id)}
                    className={`border-b border-[#E4E4EC]/60 last:border-none cursor-pointer transition ${
                      isSelected ? "bg-[#E6E2FC]/45" : "hover:bg-[#F9F9FC]"
                    }`}
                  >
                    <td className="py-3 pr-2">
                      <div className="flex items-center gap-2.5">
                        <EmployeeAvatar name={emp.fullName} avatarUrl={emp.avatarUrl} size="md" />
                        <div>
                          <div className="font-semibold text-[#0E0E12]">{emp.fullName}</div>
                          <div className="text-[11px] text-[#6B6B7B]">{emp.workEmail}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 font-mono-num font-medium">{emp.employeeCode}</td>
                    <td className="py-3 text-[#6B6B7B]">{emp.departmentName}</td>
                    <td className="py-3 text-[#0E0E12]">{emp.designationTitle}</td>
                    <td className="py-3 text-right">
                      <StatusPill tone={statusToTone(emp.lifecycleStatus)}>{emp.lifecycleStatus}</StatusPill>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Right Detail Panel */}
        {selected && (
          <aside className="bg-white rounded-[20px] border border-[#E4E4EC] p-5 sticky top-20">
            <div className="flex items-center gap-3 pb-4 border-b border-[#E4E4EC]">
              <EmployeeAvatar name={selected.fullName} avatarUrl={selected.avatarUrl} size="lg" />
              <div className="min-w-0">
                <div className="font-bold text-base truncate">{selected.fullName}</div>
                <div className="text-xs text-[#6B6B7B] truncate">
                  {selected.designationTitle} · <span className="font-mono-num">{selected.employeeCode}</span>
                </div>
              </div>
            </div>

            <div className="flex gap-1.5 my-4">
              {(["Overview", "Documents", "Salary", "Letters"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    activeTab === tab ? "bg-[#0E0E12] text-white" : "bg-[#F1F1F5] text-[#6B6B7B]"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {activeTab === "Overview" && (
              <dl className="space-y-3 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#6B6B7B]">Work Email</dt>
                  <dd className="font-mono-num font-medium truncate">{selected.workEmail}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6B6B7B]">Department</dt>
                  <dd className="font-medium">{selected.departmentName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6B6B7B]">Reporting Manager</dt>
                  <dd className="font-medium">{selected.managerName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6B6B7B]">Joining Date</dt>
                  <dd className="font-mono-num font-medium">{selected.joiningDate}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6B6B7B]">Assigned Shift</dt>
                  <dd className="font-mono-num font-medium">{selected.shiftTiming}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#6B6B7B]">Employment Type</dt>
                  <dd className="font-medium">{selected.employmentType}</dd>
                </div>
                {selected.statutory && (
                  <div className="flex justify-between pt-2 border-t border-[#E4E4EC]">
                    <dt className="text-[#6B6B7B]">PAN (Masked)</dt>
                    <dd className="font-mono-num font-medium">{selected.statutory.panMasked}</dd>
                  </div>
                )}
                {selected.bank && (
                  <div className="flex justify-between">
                    <dt className="text-[#6B6B7B]">Bank Account</dt>
                    <dd className="font-mono-num font-medium">{selected.bank.accountNumberMasked}</dd>
                  </div>
                )}
                {canManageEmployees && (
                  <div className="pt-3 border-t border-[#E4E4EC]">
                    <button
                      type="button"
                      onClick={() => {
                        setCredsForm({
                          employeeCode: selected.employeeCode,
                          workEmail: selected.workEmail,
                          newPassword: "",
                        });
                        setShowCredsModal(true);
                      }}
                      className="w-full rounded-full bg-[#0E0E12] text-white py-2 text-xs font-semibold hover:opacity-90"
                    >
                      Edit Email, Employee ID &amp; Password
                    </button>
                  </div>
                )}
              </dl>
            )}

            {activeTab === "Salary" && (
              <div className="text-xs">
                {selected.salary ? (
                  <dl className="space-y-2.5">
                    <div className="flex justify-between">
                      <dt className="text-[#6B6B7B]">Annual CTC</dt>
                      <dd className="font-mono-num font-bold">{formatInr(selected.salary.annualCtcInr)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#6B6B7B]">Monthly Basic</dt>
                      <dd className="font-mono-num">{formatInr(selected.salary.monthlyBasicInr)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#6B6B7B]">Monthly HRA</dt>
                      <dd className="font-mono-num">{formatInr(selected.salary.monthlyHraInr)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#6B6B7B]">Special Allowance</dt>
                      <dd className="font-mono-num">{formatInr(selected.salary.monthlySpecialInr)}</dd>
                    </div>
                  </dl>
                ) : (
                  <div className="rounded-xl bg-[#F1F1F5] p-3 text-[#6B6B7B] flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>Salary &amp; statutory details are restricted by field-level RBAC.</span>
                  </div>
                )}
              </div>
            )}

            {activeTab === "Documents" && (
              <div className="space-y-2 text-xs">
                {detailExtra?.documents.length ? (
                  detailExtra.documents.map((d) => (
                    <div key={d.id} className="rounded-xl bg-[#F9F9FC] border border-[#E4E4EC] p-3 flex justify-between items-center">
                      <div>
                        <div className="font-medium">{d.title}</div>
                        <div className="text-[11px] text-[#6B6B7B]">{d.category} · {d.verificationStatus}</div>
                      </div>
                      <a
                        href={d.downloadUrl}
                        className="rounded-full bg-[#0E0E12] text-white px-3 py-1 text-[11px] font-semibold"
                      >
                        Signed Download
                      </a>
                    </div>
                  ))
                ) : (
                  <p className="text-[#6B6B7B]">No accessible documents in private vault.</p>
                )}
              </div>
            )}

            {activeTab === "Letters" && (
              <div className="space-y-2 text-xs">
                {detailExtra?.letters.length ? (
                  detailExtra.letters.map((l) => (
                    <div key={l.id} className="rounded-xl bg-[#F9F9FC] border border-[#E4E4EC] p-3">
                      <div className="font-semibold">{l.title}</div>
                      <div className="text-[11px] text-[#6B6B7B] font-mono-num mt-0.5">
                        {l.letter_type} · {l.issued_at.slice(0, 10)}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-[#6B6B7B]">No issued letters visible for your role.</p>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Add Employee Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleAddEmployee}
            className="bg-white rounded-[22px] border border-[#E4E4EC] p-6 w-full max-w-md space-y-3"
          >
            <h3 className="text-lg font-bold">Add New Employee</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#6B6B7B] mb-1">Employee ID</label>
                <input
                  placeholder="Auto (e.g. EMP-016)"
                  value={newEmp.employeeCode}
                  onChange={(e) => setNewEmp({ ...newEmp, employeeCode: e.target.value })}
                  className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#6B6B7B] mb-1">Role</label>
                <select
                  value={newEmp.role}
                  onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value as "EMPLOYEE" | "HR_ADMIN" })}
                  className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs bg-white"
                >
                  <option value="EMPLOYEE">Employee</option>
                  <option value="HR_ADMIN">HR Admin</option>
                </select>
              </div>
            </div>
            <input
              required
              placeholder="Full Name"
              value={newEmp.fullName}
              onChange={(e) => setNewEmp({ ...newEmp, fullName: e.target.value })}
              className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
            />
            <input
              required
              type="email"
              placeholder="Work Email (Login ID)"
              value={newEmp.workEmail}
              onChange={(e) => setNewEmp({ ...newEmp, workEmail: e.target.value })}
              className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
            />
            <div>
              <label className="block text-[11px] font-medium text-[#6B6B7B] mb-1">
                Initial Login Password (min 8 characters)
              </label>
              <input
                required
                minLength={8}
                type="text"
                placeholder="Set password for employee login"
                value={newEmp.password}
                onChange={(e) => setNewEmp({ ...newEmp, password: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={newEmp.departmentId}
                onChange={(e) => setNewEmp({ ...newEmp, departmentId: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs bg-white"
              >
                <option value="">Default Department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Designation"
                value={newEmp.designationTitle}
                onChange={(e) => setNewEmp({ ...newEmp, designationTitle: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="date"
                required
                value={newEmp.joiningDate}
                onChange={(e) => setNewEmp({ ...newEmp, joiningDate: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
              />
              <input
                type="number"
                required
                min={120000}
                value={newEmp.annualCtcInr}
                onChange={(e) => setNewEmp({ ...newEmp, annualCtcInr: Number(e.target.value) })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-full border border-[#E4E4EC] px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button type="submit" className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold">
                Create Employee
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Set / Reset Employee ID & Password Modal */}
      {showCredsModal && selected && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleUpdateCredentials}
            className="bg-white rounded-[22px] border border-[#E4E4EC] p-6 w-full max-w-md space-y-3.5"
          >
            <h3 className="text-lg font-bold">Credentials · {selected.fullName}</h3>
            <p className="text-xs text-[#6B6B7B]">
              Update Login Email, Employee ID, or reset password (active sessions will be revoked on password change).
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">Work Email (Login Email)</label>
              <input
                required
                type="email"
                value={credsForm.workEmail}
                onChange={(e) => setCredsForm({ ...credsForm, workEmail: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Employee ID</label>
              <input
                required
                value={credsForm.employeeCode}
                onChange={(e) => setCredsForm({ ...credsForm, employeeCode: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">New Password (leave blank to keep current)</label>
              <input
                minLength={8}
                type="text"
                placeholder="Min 8 characters"
                value={credsForm.newPassword}
                onChange={(e) => setCredsForm({ ...credsForm, newPassword: e.target.value })}
                className="w-full rounded-xl border border-[#E4E4EC] px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCredsModal(false)}
                className="rounded-full border border-[#E4E4EC] px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button type="submit" className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold">
                Save Credentials
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CSV Import Modal */}
      {showCsv && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-[22px] border border-[#E4E4EC] p-6 w-full max-w-lg space-y-3.5">
            <h3 className="text-lg font-bold">Bulk Employee CSV Import (D14)</h3>
            <p className="text-xs text-[#6B6B7B]">
              Columns: <code>fullName,workEmail,department,designation,joiningDate,annualCtcInr</code>
            </p>
            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-xl border border-[#E4E4EC] p-3 font-mono-num text-xs"
            />
            {csvPreview && (
              <div className="rounded-xl bg-[#F1F1F5] p-3 text-xs">
                <div>
                  Valid rows: <b>{csvPreview.validCount}</b> · Errors: <b>{csvPreview.errorCount}</b>
                </div>
                {csvPreview.errors.map((er) => (
                  <div key={er.lineNumber} className="text-[#B3261E] mt-1">
                    Line {er.lineNumber}: {er.error}
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCsv(false)}
                className="rounded-full border border-[#E4E4EC] px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void runCsvCheck(true)}
                className="rounded-full bg-white border border-[#E4E4EC] px-4 py-2 text-xs font-semibold"
              >
                Validate Preview
              </button>
              <button
                type="button"
                onClick={() => void runCsvCheck(false)}
                className="rounded-full bg-[#0E0E12] text-white px-5 py-2 text-xs font-semibold"
              >
                Import Employees
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

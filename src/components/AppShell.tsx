"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutGrid,
  Clock,
  CalendarDays,
  Users,
  Wallet,
  ShieldCheck,
  Briefcase,
  Settings,
  LogOut,
  Search,
  Bell,
  Plus,
  ChevronRight,
  ChevronLeft,
  Building2,
} from "lucide-react";
import { BrandLogo, EmployeeAvatar, StatusPill } from "./BrandPrimitives";

export interface ShellUser {
  userId: string;
  fullName: string;
  email: string;
  role: string;
  tenantName: string | null;
  employeeCode: string | null;
  impersonationSessionId: string | null;
}

interface SearchHit {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export function AppShell({
  user,
  children,
}: {
  user: ShellUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [expanded, setExpanded] = React.useState(false);
  const [searchQ, setSearchQ] = React.useState("");
  const [hits, setHits] = React.useState<SearchHit[]>([]);
  const [showNotifs, setShowNotifs] = React.useState(false);

  const isHrOrAdmin = ["SUPER_ADMIN", "HR_ADMIN", "MANAGER", "PAYROLL_ADMIN", "FINANCE_APPROVER", "AUDITOR"].includes(
    user.role
  );

  const navItems = [
    { href: "/app", label: "My Workspace", icon: LayoutGrid, show: true },
    { href: "/app/hr", label: "HR Pulse", icon: Building2, show: isHrOrAdmin },
    { href: "/app/attendance", label: "Attendance", icon: Clock, show: true },
    { href: "/app/directory", label: "People Directory", icon: Users, show: true },
    { href: "/app/leave", label: "Leave & Holidays", icon: CalendarDays, show: true },
    { href: "/app/payroll", label: "Payroll & Slips", icon: Wallet, show: true },
    { href: "/app/policies", label: "Vault & Policies", icon: ShieldCheck, show: true },
    { href: "/app/requests", label: "Assets & Requests", icon: Briefcase, show: true },
    { href: "/app/settings", label: "Settings & DPDP", icon: Settings, show: true },
  ].filter((i) => i.show);

  React.useEffect(() => {
    if (searchQ.trim().length < 2) {
      setHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/app/search?q=${encodeURIComponent(searchQ.trim())}`);
        if (res.ok) {
          const data = (await res.json()) as { results: SearchHit[] };
          setHits(data.results ?? []);
        }
      } catch {
        // ignore search errors
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQ]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex bg-[#F1F1F5] text-[#0E0E12]">
      {/* Left Navigation Rail */}
      <aside
        className={`no-print sticky top-0 h-screen bg-white border-r border-[#E4E4EC] flex flex-col justify-between py-4 transition-all duration-150 shrink-0 z-30 ${
          expanded ? "w-56 px-3" : "w-16 items-center px-2"
        }`}
      >
        <div className="flex flex-col gap-2 w-full">
          <div className={`flex items-center ${expanded ? "justify-between px-2" : "justify-center"} mb-4`}>
            <Link href="/app" className="flex items-center gap-2.5" title="DeploriX Flow">
              <BrandLogo size={28} />
              {expanded && <span className="font-bold text-sm tracking-tight">DeploriX Flow</span>}
            </Link>
            {expanded && (
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="p-1 rounded-full hover:bg-[#F1F1F5] text-[#6B6B7B]"
                aria-label="Collapse navigation"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
          </div>

          <nav className="flex flex-col gap-1.5" aria-label="Workspace navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  className={`group flex items-center gap-3 rounded-full transition-colors ${
                    expanded ? "px-3 py-2" : "w-10 h-10 justify-center mx-auto"
                  } ${
                    active
                      ? "bg-[#0E0E12] text-white"
                      : "text-[#6B6B7B] hover:bg-[#E6E2FC] hover:text-[#0E0E12]"
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={1.6} />
                  {expanded && <span className="text-xs font-medium truncate">{item.label}</span>}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col gap-2 w-full">
          {!expanded && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              title="Expand sidebar labels"
              aria-label="Expand sidebar labels"
              className="w-10 h-10 mx-auto rounded-full flex items-center justify-center text-[#6B6B7B] hover:bg-[#F1F1F5]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className={`flex items-center gap-3 rounded-full text-[#6B6B7B] hover:bg-[#FFE0E6] hover:text-[#B3261E] transition-colors ${
              expanded ? "px-3 py-2" : "w-10 h-10 justify-center mx-auto"
            }`}
          >
            <LogOut className="w-[18px] h-[18px] shrink-0" strokeWidth={1.6} />
            {expanded && <span className="text-xs font-medium">Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {user.impersonationSessionId && (
          <div className="bg-[#FFE6D0] text-[#B4501A] text-xs font-medium px-6 py-2 border-b border-[#FFA95C] flex items-center justify-between">
            <span>
              Customer-Approved Support Impersonation Active for <b>{user.tenantName}</b>. All actions are audited.
            </span>
            <Link href="/app/settings" className="underline font-semibold">
              Manage Session
            </Link>
          </div>
        )}

        {/* Top Bar */}
        <header className="no-print sticky top-0 z-20 bg-[#F1F1F5]/90 backdrop-blur px-6 py-3.5 flex items-center justify-between gap-4 border-b border-[#E4E4EC]/70">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#6B6B7B] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search employees, policies, tickets, or payslips..."
              className="w-full rounded-full bg-white border border-[#E4E4EC] pl-10 pr-4 py-2 text-xs focus:outline-none focus:border-[#0E0E12]"
            />
            {hits.length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white border border-[#E4E4EC] rounded-2xl shadow-lg p-2 z-50">
                {hits.map((h) => (
                  <Link
                    key={`${h.type}-${h.id}`}
                    href={h.href}
                    onClick={() => {
                      setSearchQ("");
                      setHits([]);
                    }}
                    className="flex items-center justify-between px-3 py-2 rounded-xl hover:bg-[#F1F1F5] text-xs"
                  >
                    <div>
                      <div className="font-medium text-[#0E0E12]">{h.title}</div>
                      <div className="text-[#6B6B7B]">{h.subtitle}</div>
                    </div>
                    <StatusPill tone="info">{h.type}</StatusPill>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 bg-white border border-[#E4E4EC] rounded-full px-3 py-1 text-xs font-medium">
              <span>{user.tenantName ?? "Workspace"}</span>
              <span className="text-[#6B6B7B]">·</span>
              <span className="font-mono-num text-[#4A3FB0]">{user.role.replace("_", " ")}</span>
            </span>

            <Link
              href="/app/leave"
              title="Quick Apply Leave"
              className="w-9 h-9 rounded-full bg-white border border-[#E4E4EC] flex items-center justify-center hover:bg-[#E6E2FC] transition-colors"
            >
              <Plus className="w-4 h-4" />
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifs((s) => !s)}
                aria-label="Notifications"
                className="w-9 h-9 rounded-full bg-white border border-[#E4E4EC] flex items-center justify-center hover:bg-[#E6E2FC] transition-colors relative"
              >
                <Bell className="w-4 h-4" />
                <span className="w-2 h-2 rounded-full bg-[#FF7FC6] absolute top-1.5 right-2" />
              </button>
              {showNotifs && (
                <div className="absolute right-0 mt-2 w-72 bg-white border border-[#E4E4EC] rounded-2xl shadow-lg p-3 z-50 text-xs">
                  <div className="font-semibold mb-2">Notifications</div>
                  <div className="space-y-2">
                    <Link
                      href="/app/policies"
                      onClick={() => setShowNotifs(false)}
                      className="block p-2 rounded-xl bg-[#F1F1F5] hover:bg-[#E6E2FC]"
                    >
                      <div className="font-medium">POSH Policy v2.1 Due 15 Dec</div>
                      <div className="text-[#6B6B7B]">Annual mandatory acknowledgement</div>
                    </Link>
                    <Link
                      href="/app/requests"
                      onClick={() => setShowNotifs(false)}
                      className="block p-2 rounded-xl bg-[#F1F1F5] hover:bg-[#E6E2FC]"
                    >
                      <div className="font-medium">Asset Handover AST-014</div>
                      <div className="text-[#6B6B7B]">E-Sign MacBook Pro 14&quot; handover</div>
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link href="/app/settings" className="flex items-center gap-2 pl-1">
              <EmployeeAvatar name={user.fullName} size="md" />
            </Link>
          </div>
        </header>

        <main className="flex-1 px-6 pb-10 pt-2 max-w-[1380px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}

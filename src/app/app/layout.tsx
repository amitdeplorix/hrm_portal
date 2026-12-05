import { redirect } from "next/navigation";
import { ensureSeeded } from "@/db/seed";
import { getServerSession } from "@/lib/security/auth";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await ensureSeeded();
  const session = await getServerSession();
  if (!session) {
    redirect("/login");
  }
  if (!session.tenantId && session.role === "PLATFORM_OWNER") {
    redirect("/platform");
  }

  return (
    <AppShell
      user={{
        userId: session.userId,
        fullName: session.fullName,
        email: session.email,
        role: session.role,
        tenantName: session.tenantName,
        employeeCode: session.employeeCode,
        impersonationSessionId: session.impersonationSessionId,
      }}
    >
      {children}
    </AppShell>
  );
}

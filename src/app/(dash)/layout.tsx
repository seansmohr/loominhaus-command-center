import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getShell } from "@/lib/queries";
import { AppShell } from "@/components/shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const shell = await getShell();
  return <AppShell shell={shell}>{children}</AppShell>;
}

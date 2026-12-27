import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/DashboardClient";
import { getAuthenticatedSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getAuthenticatedSession();
  if (!session) {
    redirect("/login");
  }

  return <DashboardClient user={session.user} />;
}

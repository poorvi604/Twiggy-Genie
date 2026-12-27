import { redirect } from "next/navigation";
import { OrdersClient } from "@/components/OrdersClient";
import { getAuthenticatedSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ orderId?: string }>;
}) {
  const session = await getAuthenticatedSession();
  if (!session) {
    redirect("/login");
  }

  const params = await searchParams;
  return <OrdersClient initialOrderId={params.orderId} />;
}

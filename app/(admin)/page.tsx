import type { Metadata } from "next";

import { AdminUnavailable } from "@/components/admin-unavailable";
import { requireAdmin } from "@/lib/server-auth";
import { DashboardOverview } from "@/components/dashboard-overview";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default async function DashboardPage() {
  const admin = await requireAdmin();
  if (admin.status === "unavailable") return <AdminUnavailable />;
  return <DashboardOverview initial={admin.overview} />;
}

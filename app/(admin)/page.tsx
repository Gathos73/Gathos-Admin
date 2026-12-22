import type { Metadata } from "next";

import { requireAdmin } from "@/lib/server-auth";
import { DashboardOverview } from "@/components/dashboard-overview";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default async function DashboardPage() {
  const { overview } = await requireAdmin();
  return <DashboardOverview initial={overview} />;
}

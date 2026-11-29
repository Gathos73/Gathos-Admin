import { CampaignView } from "@/components/offer-campaigns";
export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  return <CampaignView id={(await params).id} />;
}

import { apiFetch } from "./api";
export type OfferPlan = { id: string; name: string; code: string; price_minor: number; currency: string; billing_interval: string };
export type Offer = { id: string; name: string; email: string; customer_name: string; code: string; percentage: number;
  plans: (Omit<OfferPlan, "id"> & { plan_id: string })[]; subject: string; message: string; expires_at: string;
  status: string; coupon_ready: boolean; last_error: string | null; checkout_id: string | null;
  email_status: string; email_error: string | null; sent_at: string | null };
export type OfferPreview = { subject: string; html: string; url: string };
export const offerApi = <T>(path = "", body?: unknown) => apiFetch<T>("/api/backend/api/admin/offers" + path,
  body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }, true);

export type CampaignCounts = Record<"total" | "pending" | "preparing" | "queued" | "retrying" | "sent" | "failed" | "skipped" | "cancelled" | "redeemed", number>;
export type Campaign = { id: string; name: string; status: "draft" | "running" | "paused" | "completed"; revision: number;
  subject_template: string; message_template: string; percentage: number; expires_at: string;
  plans: Offer["plans"]; counts: CampaignCounts; created_at: string; launched_at: string | null };
export type CampaignRecipient = { offer_id: string; name: string; email: string; code: string; coupon_ready: boolean;
  state: string; preparation_attempts: number; preparation_next_attempt_at: string | null;
  email_status: string; delivery_attempts: number; next_attempt_at: string | null; sent_at: string | null; redeemed_at: string | null; last_error: string | null };
export type CampaignDetail = Campaign & { recipients: CampaignRecipient[]; offset: number };
export type CSVPreview = { recipients: { name: string; email: string }[]; count: number;
  errors: { row: number; message: string }[]; duplicates: { row: number; email: string }[] };
export const campaignApi = <T>(path = "", body?: unknown) => apiFetch<T>("/api/backend/api/admin/offer-campaigns" + path,
  body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }, true);

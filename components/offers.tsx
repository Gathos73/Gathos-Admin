"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { offerApi, type Offer, type OfferPlan, type OfferPreview } from "@/lib/offers";

function money(plan: Pick<OfferPlan, "price_minor" | "currency">) {
  const format = new Intl.NumberFormat("en-US", { style: "currency", currency: plan.currency });
  return format.format(plan.price_minor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}
const failureMessage = (cause: unknown) => cause instanceof Error ? cause.message : "The request could not be completed.";

export function Offers() {
  const [rows, setRows] = useState<Offer[]>([]);
  const [plans, setPlans] = useState<OfferPlan[]>([]);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<Offer | null>(null);
  const [preview, setPreview] = useState<OfferPreview | null>(null);
  const [editingEmail, setEditingEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestId = useRef("");
  const sendRequest = useRef<{ offerId: string; requestId: string } | null>(null);
  const load = useCallback(async () => {
    const [result, catalog] = await Promise.all([
      offerApi<{ offers: Offer[]; total: number }>(`?offset=${offset}`),
      offerApi<{ plans: OfferPlan[] }>("/plans"),
    ]);
    setRows(result.offers); setTotal(result.total); setPlans(catalog.plans); setLoading(false);
  }, [offset]);
  useEffect(() => { const timer = setTimeout(() => { void load().catch(cause => { setError(failureMessage(cause)); setLoading(false); }); }, 0); return () => clearTimeout(timer); }, [load]);

  async function inspect(offer: Offer) {
    setBusy(true); setEditingEmail(false); setError(""); setNotice(""); setPreview(null); setSelected(null);
    try {
      const [detail, rendered] = await Promise.all([offerApi<Offer>(`/${offer.id}`), offerApi<OfferPreview>(`/${offer.id}/preview`)]);
      setSelected(detail); setPreview(rendered); setCreating(false);
    } catch (cause) { setError(failureMessage(cause)); }
    finally { setBusy(false); }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    if (!requestId.current) requestId.current = crypto.randomUUID();
    setBusy(true); setError(""); setNotice("");
    try {
      const offer = await offerApi<Offer>("", {
        request_id: requestId.current, name: form.get("name"), customer_name: form.get("customer_name"),
        email: form.get("email"), code: form.get("code"), percentage: Number(form.get("percentage")),
        plan_ids: form.getAll("plan_ids"), subject: form.get("subject"), message: form.get("message"),
        expires_at: new Date(String(form.get("expires_at"))).toISOString(),
      });
      requestId.current = ""; setCreating(false); await load();
      setSelected(offer); setPreview(await offerApi<OfferPreview>(`/${offer.id}/preview`));
      setNotice("Draft saved. Review the email, then prepare the coupon and send.");
    } catch (cause) { setError(failureMessage(cause)); }
    finally { setBusy(false); }
  }
  async function saveEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const updated = await offerApi<Offer>(`/${selected.id}/email`, { subject: form.get("subject"), message: form.get("message") });
      setSelected(updated); setPreview(await offerApi<OfferPreview>(`/${selected.id}/preview`));
      setEditingEmail(false); setNotice("Personal message saved. Preview updated.");
    } catch (cause) { setError(failureMessage(cause)); }
    finally { setBusy(false); }
  }
  async function action(kind: "prepare" | "send" | "revoke") {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (kind === "send" && sendRequest.current?.offerId !== selected.id) {
        sendRequest.current = { offerId: selected.id, requestId: crypto.randomUUID() };
      }
      await offerApi(`/${selected.id}/${kind}`, kind === "send" ? { request_id: sendRequest.current!.requestId } : {});
      if (kind === "send") sendRequest.current = null;
      setSelected(await offerApi<Offer>(`/${selected.id}`)); await load();
      setNotice(kind === "send" ? "Email queued. Delivery failures will retry automatically." : kind === "prepare" ? "Coupon created in Dodo." : "Offer withdrawn.");
    } catch (cause) { setError(failureMessage(cause)); }
    finally { setBusy(false); }
  }
  const available = selected && ["ready", "draft"].includes(selected.status);
  return <div className="compute-page offers-page">
    <div className="record-page-header"><div><p className="section-kicker">Customer offers</p><h1>Offers</h1><p className="compute-section-description">Create a personal discount and send an invitation to redeem it.</p></div>
      <div className="dialog-actions"><Link className="button" href="/offers/campaigns">Sales campaigns</Link><button className="button" disabled={busy} onClick={() => { setError(""); void load().catch(cause => setError(failureMessage(cause))); }}>Refresh</button><button className="button button--primary" disabled={busy} onClick={() => { setCreating(true); setSelected(null); setPreview(null); setError(""); setNotice(""); requestId.current = ""; }}>New offer</button></div></div>
    {error && <p role="alert" className="compute-notice compute-notice--error">{error}</p>}
    {notice && <p role="status" className="compute-notice">{notice}</p>}
    {creating && <form className="compute-form-section offer-form" onSubmit={create} onChange={() => { requestId.current = ""; }}>
      <h2>New offer</h2><div className="offer-fields">
        <label>Offer name<input name="name" required maxLength={160} placeholder="Alex — welcome offer" /></label>
        <label>Customer name<input name="customer_name" required maxLength={160} autoComplete="off" /></label>
        <label>Customer email<input name="email" type="email" required maxLength={320} autoComplete="off" /></label>
        <label>Coupon code<input name="code" required minLength={3} maxLength={16} pattern="[A-Za-z0-9_-]+" placeholder="ALEX25X7" /></label>
        <label>Discount (%)<input name="percentage" type="number" required min={1} max={99} step={1} defaultValue={25} /></label>
        <label>Expires at (your local time)<input name="expires_at" type="datetime-local" required /></label>
      </div>
      <fieldset><legend>Eligible plans</legend>{plans.length ? plans.map(plan => <label className="offer-plan" key={plan.id}><input type="checkbox" name="plan_ids" value={plan.id} /><span>{plan.name} · {money(plan)}{plan.billing_interval === "none" ? " one-time" : ` / ${plan.billing_interval}`}</span></label>) : <p>No paid plans with a Dodo product are available.</p>}</fieldset>
      <label>Email subject<input name="subject" required maxLength={200} defaultValue="A special Gathos offer for you" /></label>
      <label>Personal message<textarea name="message" required maxLength={5000} rows={5} defaultValue="We’d love to have you with us. Here’s a personal discount to help you get started." /></label>
      <p className="compute-section-description">The email includes the customer’s name, discount, eligible plans, expiry and redemption button. You can preview it before sending.</p>
      <div className="dialog-actions"><button className="button" type="button" disabled={busy} onClick={() => setCreating(false)}>Cancel</button><button className="button button--primary" disabled={busy || !plans.length}>{busy ? "Saving…" : "Save and preview"}</button></div>
    </form>}
    {selected && preview && <section className="compute-form-section offer-review" aria-label="Offer preview">
      <div className="record-page-header"><div><h2>{selected.name}</h2><p>{selected.customer_name} · {selected.email}</p><p>{selected.code} · {selected.percentage}% off · {selected.status}</p><p>Expires {new Date(selected.expires_at).toLocaleString()} · Email: {selected.email_status.replaceAll("_", " ")}</p></div><button className="button" onClick={() => { setSelected(null); setPreview(null); }}>Close</button></div>
      {selected.last_error && <p role="status">{selected.last_error}</p>}
      {selected.checkout_id && <p>Checkout: <a href={`/checkout-sessions/${selected.checkout_id}`}>View payment session</a></p>}
      {editingEmail && <form className="offer-form" onSubmit={saveEmail}>
        <label>Email subject<input name="subject" required maxLength={200} defaultValue={selected.subject} /></label>
        <label>Personal message<textarea name="message" required maxLength={5000} rows={5} defaultValue={selected.message} /></label>
        <div className="dialog-actions"><button type="button" className="button" disabled={busy} onClick={() => setEditingEmail(false)}>Cancel edit</button><button className="button button--primary" disabled={busy}>Save and update preview</button></div>
      </form>}
      {selected.email_error && <p role="status">{selected.email_error}</p>}
      <p><strong>Subject:</strong> {preview.subject}</p>
      <iframe title="Personalized email preview" sandbox="" srcDoc={preview.html} referrerPolicy="no-referrer" className="offer-email-preview" />
      <div className="dialog-actions">
        {available && selected.email_status === "not_sent" && <button className="button" disabled={busy || editingEmail} onClick={() => setEditingEmail(true)}>Edit personal message</button>}
        <button className="button" disabled={busy || editingEmail || !selected.coupon_ready} onClick={() => { void navigator.clipboard.writeText(preview.url).then(() => setNotice("Redemption link copied.")).catch(() => setError("Could not copy the link.")); }}>Copy redemption link</button>
        {!selected.coupon_ready && available && <button className="button button--primary" disabled={busy} onClick={() => void action("prepare")}>Create coupon in Dodo</button>}
        {available && selected.coupon_ready && <button className="button button--primary" disabled={busy || editingEmail || ["pending", "sending"].includes(selected.email_status)} onClick={() => void action("send")}>{selected.sent_at ? "Resend email" : "Send email"}</button>}
        {available && <button className="button button--danger" disabled={busy} onClick={() => void action("revoke")}>Withdraw offer</button>}
      </div>
    </section>}
    <div className="compute-inventory"><div className="compute-table-wrap"><table className="compute-table"><thead><tr><th>Offer</th><th>Customer</th><th>Discount</th><th>Status</th><th>Email</th><th>Expiry</th></tr></thead><tbody>
      {loading ? <tr><td colSpan={6}>Loading offers…</td></tr> : !rows.length ? <tr><td colSpan={6}>No offers yet. Create your first personal offer.</td></tr> : rows.map(row => <tr key={row.id}><td><button className="button" disabled={busy} onClick={() => void inspect(row)}>{row.name}</button></td><td>{row.customer_name}<br />{row.email}</td><td>{row.percentage}% · {row.code}</td><td>{row.status}</td><td>{row.email_status.replaceAll("_", " ")}</td><td>{new Date(row.expires_at).toLocaleString()}</td></tr>)}
    </tbody></table></div><div className="compute-pagination"><span>{total} offers</span><button className="button" disabled={busy || offset === 0} onClick={() => setOffset(value => Math.max(0, value - 50))}>Previous</button><button className="button" disabled={busy || offset + 50 >= total} onClick={() => setOffset(value => value + 50)}>Next</button></div></div>
  </div>;
}

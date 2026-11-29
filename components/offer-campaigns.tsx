"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { campaignApi, offerApi, type Campaign, type CampaignDetail, type CSVPreview, type OfferPlan, type OfferPreview } from "@/lib/offers";

const failureMessage = (cause: unknown) => cause instanceof Error ? cause.message : "The request could not be completed.";
const placeholders = "{{name}}, {{first_name}}, {{email}}, {{coupon_code}}, {{discount}}, {{expiry}}, {{plans}}";
const sample = "name,email\nAlex Smith,alex@example.com\nSam Jones,sam@example.com\n";
function Header({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="record-page-header"><div><p className="section-kicker">Customer offers</p><h1>{title}</h1><p className="compute-section-description">Personalized sales offers with individual coupons and redemption links.</p></div><div className="dialog-actions">{children}</div></div>;
}
function Totals({ campaign }: { campaign: Campaign }) {
  return <div className="campaign-totals">{(["total", "pending", "preparing", "queued", "retrying", "sent", "failed", "skipped", "cancelled", "redeemed"] as const).map(key => <div key={key}><span>{key === "sent" ? "Sent to mail server" : key}</span><strong>{campaign.counts[key]}</strong></div>)}</div>;
}

export function CampaignList() {
  const [items, setItems] = useState<Campaign[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const result = await campaignApi<{ campaigns: Campaign[]; total: number }>(`?offset=${offset}`);
    setItems(result.campaigns); setTotal(result.total); setLoading(false);
  }, [offset]);
  useEffect(() => { const timer = setTimeout(() => { void load().catch(cause => { setError(failureMessage(cause)); setLoading(false); }); }, 0); return () => clearTimeout(timer); }, [load]);
  return <div className="compute-page offers-page"><Header title="Sales campaigns"><Link className="button" href="/offers">Individual offers</Link><Link className="button button--primary" href="/offers/campaigns/new">New campaign</Link></Header>
    {error && <p className="compute-notice compute-notice--error" role="alert">{error}</p>}
    <div className="compute-inventory"><div className="compute-table-wrap"><table className="compute-table"><thead><tr><th>Campaign</th><th>Status</th><th>Recipients</th><th>Sent</th><th>Retrying</th><th>Failed</th><th>Redeemed</th></tr></thead><tbody>
      {loading ? <tr><td colSpan={7}>Loading campaigns…</td></tr> : !items.length ? <tr><td colSpan={7}>No campaigns yet. Import a CSV to create a sales campaign.</td></tr> : items.map(item => <tr key={item.id}><td><Link className="compute-name" href={`/offers/campaigns/${item.id}`}>{item.name}</Link></td><td>{item.status}</td><td>{item.counts.total}</td><td>{item.counts.sent}</td><td>{item.counts.retrying}</td><td>{item.counts.failed}</td><td>{item.counts.redeemed}</td></tr>)}
    </tbody></table></div><div className="compute-pagination"><span>{total} campaigns</span><button className="button" disabled={offset === 0} onClick={() => setOffset(value => Math.max(0, value - 20))}>Previous</button><button className="button" disabled={offset + 20 >= total} onClick={() => setOffset(value => value + 20)}>Next</button></div></div>
  </div>;
}

export function CampaignForm() {
  const router = useRouter();
  const [plans, setPlans] = useState<OfferPlan[]>([]);
  const [csv, setCsv] = useState("");
  const [parsed, setParsed] = useState<CSVPreview | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef("");
  const readVersion = useRef(0);
  useEffect(() => { void offerApi<{ plans: OfferPlan[] }>("/plans").then(result => setPlans(result.plans)).catch(cause => setError(failureMessage(cause))); }, []);
  async function importCSV(file?: File) {
    const version = ++readVersion.current;
    setParsed(null); setCsv(""); setError(""); requestId.current = "";
    if (!file) return;
    setFileName(file.name); setImporting(true);
    try {
      if (file.size > 256000) throw new Error("CSV must be 256 KB or smaller.");
      const text = await file.text();
      const result = await campaignApi<CSVPreview>("/import-preview", { csv_text: text });
      if (version === readVersion.current) { setCsv(text); setParsed(result); }
    } catch (cause) { if (version === readVersion.current) setError(failureMessage(cause)); }
    finally { if (version === readVersion.current) setImporting(false); }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsed || parsed.errors.length || !parsed.count) return;
    const form = new FormData(event.currentTarget);
    requestId.current ||= crypto.randomUUID();
    setBusy(true); setError("");
    try {
      const campaign = await campaignApi<Campaign>("", { request_id: requestId.current, name: form.get("name"),
        csv_text: csv, percentage: Number(form.get("percentage")), code_prefix: form.get("code_prefix"),
        expires_at: new Date(String(form.get("expires_at"))).toISOString(), plan_ids: form.getAll("plan_ids"),
        subject_template: form.get("subject_template"), message_template: form.get("message_template") });
      router.push(`/offers/campaigns/${campaign.id}`);
    } catch (cause) { setError(failureMessage(cause)); setBusy(false); }
  }
  return <div className="compute-page offers-page"><Header title="New sales campaign"><Link className="button" href="/offers/campaigns">Back to campaigns</Link></Header>
    {error && <p className="compute-notice compute-notice--error" role="alert">{error}</p>}
    <form className="compute-form-section offer-form" onSubmit={create} onChange={() => { requestId.current = ""; }}>
      <div className="offer-fields"><label>Campaign name<input name="name" required maxLength={160} placeholder="December sale" disabled={busy} /></label><label>Coupon prefix<input name="code_prefix" required maxLength={4} pattern="[A-Za-z0-9]+" defaultValue="SALE" disabled={busy} /></label>
      <label>Discount (%)<input name="percentage" type="number" min={1} max={99} step={1} required defaultValue={25} disabled={busy} /></label><label>Expires at (your local time)<input name="expires_at" type="datetime-local" required disabled={busy} /></label></div>
      <fieldset disabled={busy}><legend>Eligible plans</legend>{plans.map(plan => <label className="offer-plan" key={plan.id}><input type="checkbox" name="plan_ids" value={plan.id} /><span>{plan.name} ({plan.code})</span></label>)}</fieldset>
      <section className="campaign-import"><h2>Import customers</h2><p>Use UTF-8 CSV with <code>name,email</code> headers. Up to 1,000 rows and 256 KB. Duplicate emails are skipped; invalid rows must be corrected.</p>
        <a download="campaign-customers.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`}>Download sample CSV</a>
        <label>Customer CSV<input accept=".csv,text/csv" type="file" disabled={busy || importing} onChange={event => { void importCSV(event.target.files?.[0]); }} /></label>
        {importing && <p role="status">Validating CSV…</p>}
        {parsed && <><p role="status">{fileName}: {parsed.count} unique recipients · {parsed.duplicates.length} duplicates skipped · {parsed.errors.length} invalid rows</p>
          {!!parsed.errors.length && <ul role="alert">{parsed.errors.slice(0,20).map(issue => <li key={issue.row}>Row {issue.row}: {issue.message}</li>)}</ul>}
          <div className="compute-table-wrap"><table className="compute-table"><thead><tr><th>Name</th><th>Email</th></tr></thead><tbody>{parsed.recipients.slice(0,10).map(row => <tr key={row.email}><td>{row.name}</td><td>{row.email}</td></tr>)}</tbody></table></div><p>Showing the first 10 recipients. Existing marketing opt-outs and bounced addresses will be skipped at dispatch.</p></>}
      </section>
      <h2>Email template</h2><p className="compute-section-description">Supported placeholders: <code>{placeholders}</code>. Each email also includes the offer details, expiry, redemption button and unsubscribe link.</p>
      <label>Email subject template<input name="subject_template" required maxLength={200} defaultValue="{{first_name}}, your Gathos sale offer is here" disabled={busy} /></label>
      <label>Personal message template<textarea name="message_template" required maxLength={5000} rows={6} defaultValue={"Hi {{first_name}},\nEnjoy {{discount}} off with your personal code {{coupon_code}}. We’d love to have you with us."} disabled={busy} /></label>
      <p>Saving creates a draft with personalized previews. Coupons and emails are prepared only after you launch the campaign.</p>
      <button className="button button--primary" disabled={busy || importing || !parsed?.count || !!parsed.errors.length || !plans.length}>{busy ? "Saving campaign…" : "Save draft and review"}</button>
    </form>
  </div>;
}

export function CampaignView({ id }: { id: string }) {
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<(OfferPreview & { name: string; email: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [templateDirty, setTemplateDirty] = useState(false);
  const load = useCallback(async () => {
    const data = await campaignApi<CampaignDetail>(`/${id}?offset=${offset}`);
    setCampaign(data); setSelected(value => value || data.recipients[0]?.offer_id || "");
  }, [id, offset]);
  useEffect(() => {
    const timer = setTimeout(() => { void load().catch(cause => setError(failureMessage(cause))); }, 0);
    return () => clearTimeout(timer);
  }, [load]);
  const status = campaign?.status;
  useEffect(() => {
    if (!status || !["running", "paused"].includes(status)) return;
    const interval = setInterval(() => { void load().catch(cause => setError(failureMessage(cause))); }, 5000);
    return () => clearInterval(interval);
  }, [load, status]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    void campaignApi<OfferPreview & { name: string; email: string }>(`/${id}/preview?offer_id=${selected}`)
      .then(value => { if (!controller.signal.aborted) setPreview(value); })
      .catch(cause => { if (!controller.signal.aborted) setError(failureMessage(cause)); });
    return () => controller.abort();
  }, [id, selected]);
  async function action(kind: "launch" | "pause" | "resume" | "retry") {
    if (!campaign) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await campaignApi(`/${id}/${kind}`, { revision: campaign.revision }); await load();
      setNotice(kind === "pause" ? "Paused. A message already being submitted may finish." : kind === "retry" ? "Failed preparations and pending deliveries queued for retry. Already sent recipients will not be resent." : "Campaign queued. Progress refreshes automatically.");
    } catch (cause) { setError(failureMessage(cause)); await load().catch(() => {}); }
    finally { setBusy(false); }
  }
  async function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!campaign) return;
    const form = new FormData(event.currentTarget); setBusy(true); setError("");
    try {
      await campaignApi(`/${id}/template`, { revision: campaign.revision, subject_template: form.get("subject_template"), message_template: form.get("message_template") });
      await load(); setPreview(await campaignApi(`/${id}/preview?offer_id=${selected}`)); setTemplateDirty(false); setNotice("Template saved and personalized previews updated.");
    } catch (cause) { setError(failureMessage(cause)); }
    finally { setBusy(false); }
  }
  function page(next: number) { setSelected(""); setPreview(null); setOffset(next); }
  if (!campaign) return <div className="compute-page offers-page"><Header title="Sales campaign" />{error ? <p role="alert">{error}</p> : <p>Loading campaign…</p>}</div>;
  const draft = campaign.status === "draft";
  return <div className="compute-page offers-page"><Header title={campaign.name}><Link className="button" href="/offers/campaigns">All campaigns</Link><button className="button" disabled={busy} onClick={() => { void load().catch(cause => setError(failureMessage(cause))); }}>Refresh</button></Header>
    {error && <p role="alert" className="compute-notice compute-notice--error">{error}</p>}{notice && <p role="status" className="compute-notice">{notice}</p>}
    <section className="compute-form-section"><p><strong>Status: {campaign.status}</strong> · {campaign.percentage}% off · Expires {new Date(campaign.expires_at).toLocaleString()}</p><Totals campaign={campaign} />
      <div className="dialog-actions">{draft && <button className="button button--primary" disabled={busy || !preview || templateDirty} onClick={() => void action("launch")}>Launch campaign · {campaign.counts.total} recipients</button>}
      {campaign.status === "running" && <button className="button" disabled={busy} onClick={() => void action("pause")}>Pause campaign</button>}
      {campaign.status === "paused" && <button className="button button--primary" disabled={busy} onClick={() => void action("resume")}>Resume campaign</button>}
      {["running", "completed"].includes(campaign.status) && (campaign.counts.failed > 0 || campaign.counts.retrying > 0) && <button className="button" disabled={busy} onClick={() => void action("retry")}>Retry failures</button>}</div>
      <p className="compute-section-description">Sent means accepted by the mail server. Delivery failures retry automatically; this view does not measure inbox placement or opens.</p>
    </section>
    {draft && <form className="compute-form-section offer-form" key={campaign.revision} onChange={() => setTemplateDirty(true)} onSubmit={saveTemplate}>
      <h2>Edit email template</h2><p>Supported placeholders: <code>{placeholders}</code></p>
      <label>Email subject template<input name="subject_template" required maxLength={200} defaultValue={campaign.subject_template} disabled={busy} /></label>
      <label>Personal message template<textarea name="message_template" required maxLength={5000} rows={5} defaultValue={campaign.message_template} disabled={busy} /></label>
      <button className="button" disabled={busy}>Save template and update previews</button><p>Save edits before launching. Templates are locked after launch.</p>
    </form>}
    <section className="compute-form-section"><h2>Personalized email preview</h2><label>Preview customer<select value={selected} onChange={event => { setSelected(event.target.value); setPreview(null); }}>{campaign.recipients.map(row => <option key={row.offer_id} value={row.offer_id}>{row.name} · {row.email}</option>)}</select></label>
      {preview ? <><p><strong>To:</strong> {preview.name} · {preview.email}</p><p><strong>Subject:</strong> {preview.subject}</p><iframe className="offer-email-preview" title="Campaign email preview" sandbox="" referrerPolicy="no-referrer" srcDoc={preview.html} /></> : <p>Loading preview…</p>}
    </section>
    <div className="compute-inventory"><div className="compute-table-wrap"><table className="compute-table"><thead><tr><th>Customer</th><th>Coupon</th><th>Preparation</th><th>Email</th><th>Attempts</th><th>Next retry</th><th>Sent</th><th>Redeemed</th><th>Issue</th></tr></thead><tbody>{campaign.recipients.map(row => <tr key={row.offer_id}>
      <td>{row.name}<br />{row.email}</td><td>{row.code}</td><td>{row.state}{row.coupon_ready ? " · ready" : ""}</td><td>{row.email_status.replaceAll("_", " ")}</td><td>{row.preparation_attempts} prepare / {row.delivery_attempts} send</td><td>{row.next_attempt_at || row.preparation_next_attempt_at ? new Date(row.next_attempt_at || row.preparation_next_attempt_at!).toLocaleString() : "—"}</td><td>{row.sent_at ? new Date(row.sent_at).toLocaleString() : "—"}</td><td>{row.redeemed_at ? "Yes" : "—"}</td><td>{row.last_error || "—"}</td>
    </tr>)}</tbody></table></div><div className="compute-pagination"><span>{campaign.counts.total} recipients</span><button className="button" disabled={busy || offset === 0} onClick={() => page(Math.max(0, offset - 50))}>Previous</button><button className="button" disabled={busy || offset + 50 >= campaign.counts.total} onClick={() => page(offset + 50)}>Next</button></div></div>
  </div>;
}

"use client";

import { useEffect, useState } from "react";
import { AdminLoginForm, type Action } from "@/components/admin-login-form";

type Security = { email: string; totp: boolean; passkeys: { id: string; created: number }[]; remaining: number };
type Change = { action: Action; label: string; keyId?: string };

export default function AccountSecurity() {
  const [info, setInfo] = useState<Security>();
  const [change, setChange] = useState<Change>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/backend/api/admin/mfa/status", { cache: "no-store", signal: abort.signal })
      .then(res => { if (!res.ok) throw new Error(); return res.json(); })
      .then(setInfo).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, []);
  function button(action: Action, label: string, keyId?: string) {
    return <button type="button" onClick={() => setChange({ action, label, keyId })}>{label}</button>;
  }
  return <section className="mfa-security">
    <div className="resource-eyebrow">Administrator account</div>
    <h1>Sign-in security</h1>
    {error && <p role="alert">Could not load sign-in methods. Reload to try again.</p>}
    {!error && !info && <p role="status">Loading methods…</p>}
    {info && (change ? <article>
      <h2>{change.label}</h2>
      <p>Confirm your password and current second factor. Changes sign out your other admin sessions.</p>
      <AdminLoginForm account={info.email} action={change.action} keyId={change.keyId}
        returnPath="/account-security" cancel={() => setChange(undefined)} />
    </article> : <>
      <p>Two-factor authentication is required for {info.email}. Keep a backup method on a separate device.</p>
      <article><h2>Passkeys</h2>
        {info.passkeys.map((key, i) => <div key={key.id}>
          <p>Passkey {i + 1} · Added {new Date(key.created * 1000).toLocaleString()}</p>
          {(info.totp || info.passkeys.length > 1) && button("remove-passkey", "Remove passkey " + (i + 1), key.id)}
        </div>)}
        {info.passkeys.length < 8 && button("passkey", "Add passkey")}
      </article>
      <article><h2>Authenticator app</h2>
        <p>{info.totp ? "A six-digit code is enabled." : "Generate codes offline with an authenticator app."}</p>
        {button("totp", info.totp ? "Replace authenticator" : "Set up authenticator")}
        {info.totp && info.passkeys.length > 0 && button("remove-totp", "Remove authenticator")}
      </article>
      <article><h2>Recovery codes</h2><p>{info.remaining} available. Generating a new set invalidates the previous set.</p>
        {button("codes", "Replace recovery codes")}</article>
      <article><h2>Admin sessions</h2><p>End all your admin sessions, including this one. Dashboard stays signed in.</p>
        {button("logout-all", "Sign out on all devices")}</article>
    </>)}
  </section>;
}

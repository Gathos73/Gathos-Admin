"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import {
  startAuthentication, startRegistration,
  type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

type Method = "passkey" | "totp" | "recovery";
export type Action = "login" | "totp" | "passkey" | "codes" | "remove-passkey" | "remove-totp" | "logout-all";
type Step = { step: "bootstrap"; sent: boolean; challenge: string }
  | { step: "verify"; methods: Method[]; options: PublicKeyCredentialRequestOptionsJSON; challenge: string }
  | { step: "register"; challenge: string } & (
      { method: "totp"; qr: string; secret: string }
      | { method: "passkey"; options: PublicKeyCredentialCreationOptionsJSON })
  | { step: "done"; codes?: string[] };

const subscribe = () => () => {};
const labels = { passkey: "Passkey", totp: "Authenticator app", recovery: "Recovery code" };

async function post(path: string, body: object): Promise<Step> {
  const response = await fetch("/api/backend/api/admin/" + path, {
    body: JSON.stringify(body), method: "POST", credentials: "same-origin",
    headers: { "content-type": "application/json" }, cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.step) {
    const message = data?.error ?? data?.detail;
    throw new Error(typeof message === "string" ? message : "Could not verify your details. Please try again.");
  }
  return data;
}

export function AdminLoginForm({ returnPath, action = "login", account = "", keyId = "", cancel }: {
  returnPath: string; action?: Action; account?: string; keyId?: string; cancel?: () => void;
}) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const [email, setEmail] = useState(account);
  const [password, setPassword] = useState("");
  const [proof, setProof] = useState<Step>();
  const [method, setMethod] = useState<Method>("passkey");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || proof?.step === "done") return;
    setBusy(true);
    setError("");
    try {
      let next: Step;
      if (!proof) {
        next = await post("login", { email, password, action, key_id: keyId });
        setPassword("");
      } else {
        let credential;
        if (proof.step === "register" && proof.method === "passkey") {
          credential = await startRegistration({ optionsJSON: proof.options });
        } else if (proof.step === "verify" && method === "passkey") {
          credential = await startAuthentication({ optionsJSON: proof.options });
        }
        next = await post("mfa/verify", { challenge: proof.challenge, method, code: code.trim(), credential });
      }
      setCode("");
      if (next.step === "done" && !next.codes) {
        window.location.replace(action === "logout-all" ? "/login?logged_out=1" : returnPath);
        return;
      }
      if (next.step === "register") setMethod(next.method);
      if (next.step === "verify") setMethod(next.methods[0]);
      setProof(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!mounted) return <div aria-busy="true" aria-label="Loading sign-in form" className="admin-login-form-placeholder" />;
  if (proof?.step === "done") return (
    <div className="admin-login-form">
      <h2>Save your recovery codes</h2>
      <p>Store these somewhere private, away from your device. Each code works once. These codes won’t be shown again.</p>
      <div className="mfa-codes">{proof.codes?.map(value => <code key={value}>{value}</code>)}</div>
      <button className="login-button" onClick={() => window.location.replace(returnPath)}>I’ve saved the codes</button>
    </div>
  );

  const choices: Method[] = proof?.step === "bootstrap" ? ["passkey", "totp"]
    : proof?.step === "verify" ? proof.methods : [];
  const bootstrap = proof?.step === "bootstrap";
  const register = proof?.step === "register";
  const needCode = bootstrap || method !== "passkey";

  return <form className="admin-login-form" onSubmit={submit}>
    {!proof ? <>
      <div className="login-field">
        <label htmlFor="admin-email">Email</label>
        <input id="admin-email" autoComplete="username" type="email" required readOnly={!!account}
          autoCapitalize="none" spellCheck={false} name="email" disabled={busy} value={email}
          onChange={e => setEmail(e.target.value)} />
      </div>
      <div className="login-field">
        <label htmlFor="admin-password">Password</label>
        <input id="admin-password" autoComplete="current-password" type="password" required
          name="password" disabled={busy} value={password} onChange={e => setPassword(e.target.value)} />
      </div>
    </> : <>
      <h2>{bootstrap ? "Confirm your email" : register ? "Set up " + labels[method].toLowerCase() : "Verify your identity"}</h2>
      {bootstrap && <p>{proof.sent ? "Enter the code sent to " + email + ". It expires in five minutes."
        : "Email delivery is unavailable. Ask your platform owner for a one-time enrollment code."} Choose a method to set up.</p>}
      {choices.length > 0 && <div className="mfa-choices" role="group" aria-label="Verification method">
        {choices.map(choice => <button type="button" key={choice} aria-pressed={choice === method} disabled={busy}
          onClick={() => { setMethod(choice); setCode(""); setError(""); }}>{labels[choice]}</button>)}
      </div>}
      {register && proof.method === "totp" && <>
        <p>Scan this QR code in your authenticator app. Enter its six-digit code below to finish.</p>
        {/* A private, local data URL must never go through an image optimizer. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="mfa-qr" alt="Authenticator setup QR code" src={proof.qr} />
        <details><summary>Enter setup key manually</summary><code className="mfa-secret">{proof.secret}</code></details>
      </>}
      {!needCode && <p>Confirm with your device PIN, biometrics or a security key.</p>}
      {method === "recovery" && <p>Enter a single-use backup code. If you lost every method, ask your platform owner about recovery.</p>}
      {needCode && <div className="login-field">
        <label htmlFor="mfa-code">{bootstrap ? "Enrollment code" : method === "totp" ? "Six-digit code" : "Recovery code"}</label>
        <input id="mfa-code" autoComplete="one-time-code" inputMode={method === "totp" && !bootstrap ? "numeric" : "text"}
          type="text" autoCapitalize="none" spellCheck={false} required disabled={busy} maxLength={128}
          value={code} onChange={e => setCode(e.target.value)} />
      </div>}
    </>}
    {error && <p role="alert" className="login-inline-error">{error}</p>}
    <button className="login-button" type="submit" disabled={busy}>{busy ? "Checking…" : !proof || bootstrap
      ? "Continue" : method === "passkey" ? register ? "Create passkey" : "Use passkey" : "Verify code"}</button>
    {proof && <button type="button" className="login-button login-button--secondary" disabled={busy}
      onClick={() => { setProof(undefined); setCode(""); setError(""); setMethod("passkey"); }}>Start over</button>}
    {cancel && <button type="button" className="login-button login-button--secondary" disabled={busy} onClick={cancel}>Cancel</button>}
  </form>;
}

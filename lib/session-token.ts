import { createPublicKey, verify } from "node:crypto";

export type SessionIdentity = {
  userId: string;
  sid: string;
  email: string;
  name?: string | null;
  iat: number;
  exp: number;
};

// Only the admin token profile is accepted. Never use dashboard or legacy identities.
export function verifySession(token: string, now = Date.now() / 1000): SessionIdentity | null {
  try {
    return verifyAccess(token, now);
  } catch {
    return null;
  }
}

// Browser JWTs are verified only on the server. Never derive permissions from these claims.
function verifyAccess(token: string, now: number): SessionIdentity | null {
  const pem = process.env.BROWSER_JWT_PUBLIC_KEY;
  if (!pem || token.length > 8192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  const [header, body, signature] = token.split(".");
  const h = JSON.parse(Buffer.from(header, "base64url").toString());
  if (h?.typ !== "gathos-admin+jwt" || h.alg !== "RS256" || Object.keys(h).length !== 2) return null;
  const key = createPublicKey(pem.replace(/\\n/g, "\n"));
  if (key.asymmetricKeyType !== "rsa" || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    || !verify("RSA-SHA256", Buffer.from(header + "." + body), key, Buffer.from(signature, "base64url"))) return null;
  const p = JSON.parse(Buffer.from(body, "base64url").toString());
  if (p?.iss !== "gathos-api" || p.mfa !== true || p.aud !== "gathos-admin:" + (process.env.COOKIE_PREFIX || "")
    || typeof p.sub !== "string" || p.sub !== p.userId
    || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(p.sub)
    || typeof p.sid !== "string" || !/^[\w-]{43}$/.test(p.sid)
    || !Number.isSafeInteger(p.session_version) || p.session_version < 0
    || typeof p.email !== "string" || !p.email || (p.name != null && typeof p.name !== "string")
    || !Number.isSafeInteger(p.iat) || !Number.isSafeInteger(p.exp)
    || p.iat > now || p.exp <= now || p.exp <= p.iat || p.exp - p.iat > 300) return null;
  return { userId: p.userId, email: p.email, name: p.name, iat: p.iat, exp: p.exp, sid: p.sid };
}

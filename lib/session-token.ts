import { createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";

export type SessionIdentity = {
  userId: string;
  sid?: string;
  email: string;
  name?: string | null;
  iat: number;
  exp: number;
  is_superuser?: boolean;
};

// Called only by server-only modules. Matches FastAPI's signed JSON envelope.
export function verifySession(token: string, secret: string, now = Date.now() / 1000): SessionIdentity | null {
  try {
    if (token.includes(".")) return verifyAccess(token, now);
    if (!secret || token.length > 16384) return null;
    const envelope = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    if (typeof envelope.data !== "string" || typeof envelope.signature !== "string"
      || !/^[a-f0-9]{64}$/.test(envelope.signature)) return null;
    const expected = createHmac("sha256", secret).update(envelope.data).digest();
    if (!timingSafeEqual(expected, Buffer.from(envelope.signature, "hex"))) return null;
    const payload = JSON.parse(envelope.data);
    if (!payload || typeof payload !== "object"
      || typeof payload.userId !== "string" || !payload.userId
      || typeof payload.email !== "string" || !payload.email
      || typeof payload.iat !== "number" || !Number.isFinite(payload.iat)
      || typeof payload.exp !== "number" || !Number.isFinite(payload.exp)
      || payload.exp <= payload.iat || payload.exp <= now) return null;
    return payload;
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
  if (h?.typ !== "gathos-access+jwt" || h.alg !== "RS256" || Object.keys(h).length !== 2) return null;
  const key = createPublicKey(pem.replace(/\\n/g, "\n"));
  if (key.asymmetricKeyType !== "rsa" || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    || !verify("RSA-SHA256", Buffer.from(header + "." + body), key, Buffer.from(signature, "base64url"))) return null;
  const p = JSON.parse(Buffer.from(body, "base64url").toString());
  if (p?.iss !== "gathos-api" || p.aud !== "gathos-browser:" + (process.env.COOKIE_PREFIX || "")
    || typeof p.sub !== "string" || p.sub !== p.userId
    || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(p.sub)
    || typeof p.sid !== "string" || !/^[\w-]{43}$/.test(p.sid)
    || !Number.isSafeInteger(p.session_version) || p.session_version < 0
    || typeof p.email !== "string" || !p.email || (p.name != null && typeof p.name !== "string")
    || !Number.isSafeInteger(p.iat) || !Number.isSafeInteger(p.exp)
    || p.iat > now || p.exp <= now || p.exp <= p.iat || p.exp - p.iat > 900) return null;
  return { userId: p.userId, email: p.email, name: p.name, iat: p.iat, exp: p.exp, sid: p.sid };
}

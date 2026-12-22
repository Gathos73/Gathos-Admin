import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { verifySession } from "./session-token";

type Rotation = { lines: string[]; access: string } | null;
const pending = new Map<string, Promise<Rotation>>();
const credential = /^[\w-]{43}\.[\w-]{43}$/;

async function rotate(raw: string, accessName: string, refreshName: string): Promise<Rotation> {
  const base = (process.env.BACKEND_URL || "http://localhost:8000").replace(/\/+$/, "");
  const result = await fetch(base + "/api/auth/refresh", {
    method: "POST", headers: { cookie: refreshName + "=" + raw, "x-gathos-refresh": "1" },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000),
  });
  if (result.status === 401) return null;
  if (result.status !== 204) throw new Error("Refresh unavailable");
  const lines = result.headers.getSetCookie();
  const value = (name: string) => lines.find(line => line.startsWith(name + "="))
    ?.split(";", 1)[0].slice(name.length + 1) ?? "";
  const access = value(accessName);
  const next = value(refreshName);
  const identity = verifySession(access, "");
  if (lines.length !== 2 || !lines.every(line => /;\s*HttpOnly(?:;|$)/i.test(line))
    || !identity?.sid || !credential.test(next) || next === raw
    || identity.sid !== raw.split(".")[0] || identity.sid !== next.split(".")[0]) {
    throw new Error("Invalid refresh response");
  }
  return { lines, access };
}

// Refresh before routing. Never replay a mutation, expose the refresh token
// to a page, or let a failed refresh overwrite a parallel tab's cookies.
export async function browserSession(request: NextRequest): Promise<NextResponse | string[]> {
  const prefix = process.env.COOKIE_PREFIX || "";
  const refreshName = prefix + "gathos_refresh";
  const accessName = prefix + "gathos_session";
  const raw = request.cookies.get(refreshName)?.value;
  if (!raw) return [];
  const path = request.nextUrl.pathname;
  // These routes explicitly replace or revoke the prior refresh family.
  if (request.method === "POST" && /\/(?:auth\/logout|(?:otp|admin|session)\/(?:login|register))\/?$/.test(path)) return [];
  request.cookies.delete(refreshName);
  if (!process.env.BROWSER_JWT_PUBLIC_KEY || !credential.test(raw)) return [];
  const access = request.cookies.get(accessName)?.value;
  const identity = access && access.includes(".") ? verifySession(access, "") : null;
  if (access && !access.includes(".")) return [];
  if (identity && (identity.exp > Date.now() / 1000 + 30 || identity.sid !== raw.split(".")[0])) return [];
  const origin = request.headers.get("origin");
  if (origin ? origin !== (process.env.APP_ORIGIN || request.nextUrl.origin)
    : !["GET", "HEAD"].includes(request.method)) return [];
  const key = createHash("sha256").update(raw).digest("hex");
  try {
    let work = pending.get(key);
    if (!work) {
      work = rotate(raw, accessName, refreshName).finally(() => pending.delete(key));
      pending.set(key, work);
    }
    const rotated = await work;
    if (!rotated) {
      request.cookies.delete(accessName);
      return [];
    }
    request.cookies.set(accessName, rotated.access);
    return rotated.lines.map(line => request.nextUrl.hostname.endsWith(".vercel.app")
      ? line.replace(/;\s*Domain=[^;]+/i, "") : line);
  } catch {
    // A transient outage or a race on another worker must not cause logout.
    if (identity || /\/login\/?$/.test(path)) return [];
    return NextResponse.json({ error: "session_refresh_unavailable" }, {
      status: 503, headers: { "cache-control": "private, no-store", "retry-after": "2" },
    });
  }
}

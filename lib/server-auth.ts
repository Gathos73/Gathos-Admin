import { cookieName } from "@/lib/cookie-names";
import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { verifySession } from "@/lib/session-token";
import type {
  ResourceKey,
  ResourceListResponse,
  ResourceQuery,
  ResourceRecordResponse,
} from "@/lib/types";

import type { OverviewProduct, OverviewTimelineResponse, OverviewUserStatsResponse } from "./api";

export type InitialOverview = {
  timeline: OverviewTimelineResponse | null;
  users: OverviewUserStatsResponse | null;
  products: OverviewProduct[] | null;
};

type AdminCheckPayload = {
  overview?: InitialOverview;
  authenticated?: boolean;
  email?: string;
  isAdmin?: boolean;
};

export type AdminAccess =
  | { status: "authorized"; email?: string; overview?: InitialOverview }
  | { status: "unauthenticated" }
  | { status: "forbidden"; email?: string }
  | { status: "unavailable" };

export function getBackendUrl(): string {
  return (process.env.BACKEND_URL || "http://localhost:8000").replace(/\/+$/, "");
}

export async function getForwardedCookieHeader(): Promise<string> {
  return (await cookies()).toString();
}

export async function getServerResourceList(
  resource: ResourceKey,
  query: ResourceQuery,
): Promise<ResourceListResponse | null> {
  const token = (await cookies()).get(cookieName("gathos_session"))?.value;
  if (!token) return null;
  const parameters = new URLSearchParams({
    page: String(query.page),
    page_size: String(query.pageSize),
    order_by: query.orderBy,
    descending: String(query.descending),
  });
  if (query.filters && Object.keys(query.filters).length) {
    parameters.set("filters", JSON.stringify(query.filters));
  }
  try {
    const response = await fetch(
      `${getBackendUrl()}/api/admin/resources/${resource}?${parameters.toString()}`,
      {
        cache: "no-store",
        headers: { cookie: `${cookieName("gathos_session")}=${encodeURIComponent(token)}` },
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!response.ok) return null;
    return await response.json() as ResourceListResponse;
  } catch {
    return null;
  }
}

export async function getServerResourceRecord(
  resource: ResourceKey,
  recordId: string,
): Promise<ResourceRecordResponse | null> {
  const token = (await cookies()).get(cookieName("gathos_session"))?.value;
  if (!token) return null;
  try {
    const response = await fetch(
      `${getBackendUrl()}/api/admin/resources/${resource}/${encodeURIComponent(recordId)}`,
      {
        cache: "no-store",
        headers: { cookie: `${cookieName("gathos_session")}=${encodeURIComponent(token)}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) return null;
    return await response.json() as ResourceRecordResponse;
  } catch {
    // Keep the existing browser fetch/error flow as a fallback if this
    // server-to-backend prefetch is temporarily unavailable.
    return null;
  }
}

export const getAdminAccess = cache(async (): Promise<AdminAccess> => {
  const token = (await cookies()).get(cookieName("gathos_session"))?.value;
  if (!token) return { status: "unauthenticated" };
  const secret = process.env.SESSION_SECRET;
  const checkSignature = secret || token.includes(".");
  const identity = checkSignature ? verifySession(token, secret || "") : null;
  if (checkSignature && !identity) return { status: "unauthenticated" };
  const cookieHeader = `${cookieName("gathos_session")}=${encodeURIComponent(token)}`;

  // Signed role claims can outlive logout, role changes or account suspension.
  // Check current access once per server render; React cache shares the result.
  try {
    const incoming = await headers();
    const path = incoming.get("x-gathos-admin-path")?.split("?")[0];
    const renderId = incoming.get("x-gathos-render-id");
    const read = async (route: string) => {
      const started = performance.now();
      let response: Response | undefined;
      try {
        response = await fetch(`${getBackendUrl()}/api/admin/${route}`, {
          cache: "no-store", redirect: "error", headers: { cookie: cookieHeader },
          signal: AbortSignal.timeout(5_000),
        });
        return response;
      } finally {
        if (process.env.INGRESS_ACCESS_LOG === "true" && renderId && /^[\da-f-]{36}$/i.test(renderId)) {
          console.info(JSON.stringify({
            render_id: renderId, api_id: response?.headers.get("x-request-id"), view: route,
            status: response?.status ?? 0, upstream_ms: Math.round(performance.now() - started),
          }));
        }
      }
    };

    // The initial route enforces the same live role check. Never fall back
    // after an authorization failure. Older deployments may lack this route.
    const initial = path === "/";
    let response = await read(initial ? "overview/initial" : "check");
    if (initial && response.status === 404) response = await read("check");
    if (response.status === 401) {
      return { status: "unauthenticated" };
    }
    if (response.status === 403) {
      return { status: "forbidden" };
    }
    if (!response.ok) {
      return { status: "unavailable" };
    }

    const payload = (await response.json()) as AdminCheckPayload;
    if (payload.isAdmin === true) {
      return { status: "authorized", email: payload.email, ...(payload.overview ? { overview: payload.overview } : {}) };
    }
    if (payload.authenticated === true) {
      return { status: "forbidden", email: payload.email };
    }
    return { status: "unauthenticated" };
  } catch {
    return { status: "unavailable" };
  }
});

export async function requireAdmin(): Promise<Extract<AdminAccess, { status: "authorized" | "unavailable" }>> {
  const access = await getAdminAccess();

  if (access.status === "authorized" || access.status === "unavailable") {
    return access;
  }

  const requestedPath = (await headers()).get("x-gathos-admin-path") || "/";
  const parameters = new URLSearchParams({ return_to: requestedPath });
  redirect(`/login?${parameters.toString()}`);
}

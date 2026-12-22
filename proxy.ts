import { browserSession } from "./lib/browser-refresh";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

export async function proxy(request: NextRequest) {
  const rotation = await browserSession(request);
  if (rotation instanceof NextResponse) return rotation;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(
    "x-gathos-admin-path",
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
  );
  const renderId = crypto.randomUUID();
  requestHeaders.set("x-gathos-render-id", renderId);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("x-gathos-render-id", renderId);
  for (const line of rotation) response.headers.append("set-cookie", line);
  if (rotation.length) response.headers.set("cache-control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/public/|api/analytics/|.*\\.[^/]+$).*)"],
};

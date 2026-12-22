/** __Host- must be first, including on prefixed preview environments. */
export function cookieName(kind: "session" | "refresh"): string {
  return `__Host-${process.env.COOKIE_PREFIX || ""}gathos_admin_${kind}`;
}

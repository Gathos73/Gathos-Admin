import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { NextRequest } from "next/server.js";
import ts from "typescript";
import { cookieName } from "../lib/cookie-names.ts";

const source = await readFile(new URL("../app/api/backend/[...path]/route.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const deps = {
  "@/lib/cookie-names": { cookieName },
  "@/lib/client-address": { signClientAddress() {} },
  "@/lib/server-auth": { getBackendUrl: () => "https://api.example.test" },
};
const loaded = { exports: {} };
new Function("require", "module", "exports", compiled)(name => deps[name], loaded, loaded.exports);

test("admin proxy isolates credentials and rejects non-admin routes", async t => {
  const origin = process.env.APP_ORIGIN || "https://admin.example.test";
  const access = cookieName("session") + "=admin";
  const refresh = cookieName("refresh") + "=rotating";
  const cookies = ["gathos_session=dashboard", access, "gathos_refresh=dashboard", refresh].join("; ");
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push(init.headers.get("cookie"));
    const result = Response.json({});
    result.headers.append("set-cookie", "gathos_session=foreign; Path=/");
    result.headers.append("set-cookie", access + "; Domain=.example.test; Path=/");
    result.headers.append("set-cookie", access + "; Secure; SameSite=Strict; HttpOnly; Path=/");
    return result;
  });
  const invoke = (path, site = origin) => loaded.exports.POST(
    new NextRequest(origin + "/api/backend/" + path, { method: "POST", headers: { cookie: cookies, origin: site } }),
    { params: Promise.resolve({ path: path.split("/") }) },
  );
  for (const path of ["api/auth/logout", "api/auth/refresh", "api/admin/refresh", "api/admin/../auth/me"]) {
    assert.equal((await invoke(path)).status, 404);
  }
  assert.equal((await invoke("api/admin/logout", "https://other.example.test")).status, 403);
  const response = await invoke("api/admin/login");
  assert.equal(response.headers.getSetCookie().length, 1);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  await invoke("api/admin/logout");
  assert.deepEqual(seen, [access, access + "; " + refresh]);
});

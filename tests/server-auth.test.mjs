import assert from 'node:assert/strict';

import * as crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

const sessionSource = await readFile(new URL('../lib/session-token.ts', import.meta.url), 'utf8');
const sessionCompiled = ts.transpileModule(sessionSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const sessionModule = { exports: {} };
new Function('require', 'module', 'exports', sessionCompiled)(id => {
  assert.equal(id, 'node:crypto'); return crypto;
}, sessionModule, sessionModule.exports);
const { verifySession } = sessionModule.exports;

const source = await readFile(new URL('../lib/server-auth.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
function token(payload) {
  const id = '11111111-1111-4111-8111-111111111111';
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const message = encode({typ:"gathos-admin+jwt",alg:"RS256"}) + "." + encode({
    ...payload, userId:id, sub:id, iat:100, exp:200, mfa:true, session_version:0, sid:"a".repeat(43),
    iss:"gathos-api", aud:"gathos-admin:"+(process.env.COOKIE_PREFIX || ""),
  });
  return message + "." + crypto.sign("RSA-SHA256", Buffer.from(message), pair.privateKey).toString("base64url");
}

test('server resource reads forward default filters to the backend', async (t) => {
  const filters = { retired_at__isnull: 'true' };
  const response = { rows: [], pagination: { total: 0 } };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async path => {
    calls++;
    const url = new URL(path);
    assert.equal(url.pathname, '/api/admin/resources/plans');
    assert.deepEqual(JSON.parse(url.searchParams.get('filters')), filters);
    return Response.json(response);
  });
  const loaded = { exports: {} };
  const dependencies = {
    'server-only': {}, react: { cache: fn => fn },
    'next/headers': { cookies: async () => ({ get: () => ({ value: 'test-session' }) }) },
    'next/navigation': {}, '@/lib/session-token': {},
    '@/lib/cookie-names': { cookieName: name => name },
  };
  new Function('require', 'module', 'exports', compiled)(id => dependencies[id], loaded, loaded.exports);
  assert.deepEqual(await loaded.exports.getServerResourceList('plans', {
    page: 1, pageSize: 50, orderBy: 'created_at', descending: true, filters,
  }), response);
  assert.equal(calls, 1);
});

test('signed admin claims cannot bypass current backend authorization', async (t) => {
  const originalSecret = process.env.BROWSER_JWT_PUBLIC_KEY;
  process.env.BROWSER_JWT_PUBLIC_KEY = pair.publicKey.export({type:"spki",format:"pem"}).toString();
  t.after(() => {
    if (originalSecret === undefined) delete process.env.BROWSER_JWT_PUBLIC_KEY;
    else process.env.BROWSER_JWT_PUBLIC_KEY = originalSecret;
  });
  t.mock.method(Date, 'now', () => 150_000);
  let sessionToken;
  let calls = 0;
  let responseBody = { authenticated: true, isAdmin: true, email: 'admin@example.com' };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).pathname, '/api/admin/overview/initial');
    assert.equal(options.cache, 'no-store');
    calls += 1;
    return Response.json(responseBody);
  });
  const dependencies = {
    'server-only': {},
    react: { cache: (fn) => fn },
    'next/headers': {
      cookies: async () => ({
        get: () => sessionToken ? { value: sessionToken } : undefined,
        toString: () => '',
      }),
      headers: async () => ({ get: () => '/' }),
    },
    'next/navigation': { redirect: () => { throw new Error('redirect'); } },
    '@/lib/session-token': { verifySession },
    '@/lib/cookie-names': { cookieName: (name) => `${process.env.COOKIE_PREFIX || ''}${name}` },
  };
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', compiled)((id) => {
    assert.ok(id in dependencies, id);
    return dependencies[id];
  }, loaded, loaded.exports);

  sessionToken = token({ userId: 'admin', email: 'admin@example.com', is_superuser: true });
  assert.deepEqual(await loaded.exports.getAdminAccess(), {
    status: 'authorized', email: 'admin@example.com',
  });
  assert.equal(calls, 1);

  // Replay the exact signed cookie after logout/suspension.
  responseBody = { authenticated: false, isAdmin: false };
  assert.deepEqual(await loaded.exports.getAdminAccess(), { status: 'unauthenticated' });
  assert.equal(calls, 2);

  sessionToken = token({ userId: 'member', email: 'member@example.com', is_superuser: false });
  responseBody = { authenticated: true, isAdmin: false, email: 'member@example.com' };
  assert.deepEqual(await loaded.exports.getAdminAccess(), {
    status: 'forbidden', email: 'member@example.com',
  });
  assert.equal(calls, 3);

  sessionToken = token({ userId: 'legacy', email: 'legacy@example.com' });
  responseBody = { authenticated: true, isAdmin: true, email: 'legacy@example.com' };
  assert.deepEqual(await loaded.exports.getAdminAccess(), {
    status: 'authorized', email: 'legacy@example.com',
  });
  assert.equal(calls, 4);
  const overview = { products: [], users: null, timeline: null };
  responseBody = { ...responseBody, overview };
  assert.deepEqual(await loaded.exports.requireAdmin(), {
    status: 'authorized', email: 'legacy@example.com', overview,
  });
  assert.equal(calls, 5);
});

test('outages keep admin closed without redirecting to login or retrying against check', async t => {
  let status = 503;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    calls++;
    assert.equal(new URL(url).pathname, '/api/admin/overview/initial');
    if (!status) throw new DOMException('timed out', 'TimeoutError');
    return Response.json({}, { status });
  });
  const deps = {
    'server-only': {}, react: { cache: fn => fn },
    'next/headers': {
      cookies: async () => ({ get: () => ({ value: 'signed.test.cookie' }) }),
      headers: async () => ({ get: () => '/' }),
    },
    'next/navigation': { redirect: () => { throw new Error('redirect'); } },
    '@/lib/session-token': { verifySession: () => ({ userId: 'test' }) },
    '@/lib/cookie-names': { cookieName: name => name },
  };
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(id => deps[id], loaded, loaded.exports);
  for (status of [503, 502, 429, 0]) {
    assert.deepEqual(await loaded.exports.requireAdmin(), { status: 'unavailable' });
  }
  for (status of [401, 403]) await assert.rejects(loaded.exports.requireAdmin(), /redirect/);
  assert.equal(calls, 6);
});

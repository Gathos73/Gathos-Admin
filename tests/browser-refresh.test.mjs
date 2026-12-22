import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { NextRequest, NextResponse } from 'next/server.js';
import ts from 'typescript';
import { cookieName } from "../lib/cookie-names.ts";
import { verifySession } from '../lib/session-token.ts';

const source = await readFile(new URL('../lib/browser-refresh.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const dependencies = { './cookie-names': { cookieName }, 'node:crypto': crypto, 'next/server': { NextResponse }, './session-token': { verifySession } };
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled)(name => dependencies[name], loaded, loaded.exports);
const { browserSession } = loaded.exports;

test('rotates once for concurrent requests, forwards only access, and preserves login and logout', async t => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const env = process.env;
  process.env = { ...env, COOKIE_PREFIX: 'test_', BACKEND_URL: 'https://api.example.test',
    APP_ORIGIN: 'https://app.example.test', BROWSER_JWT_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'pem' }).toString() };
  t.after(() => { process.env = env; });
  const sid = 's'.repeat(43);
  const old = sid + '.' + 'r'.repeat(43);
  const next = sid + '.' + 'q'.repeat(43);
  const now = Math.floor(Date.now() / 1000);
  const sub = '11111111-1111-4111-8111-111111111111';
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const message = encode({ typ: 'gathos-admin+jwt', alg: 'RS256' }) + '.' + encode({
    sub, userId: sub, email: 'user@example.test', iat: now, mfa: true, exp: now + 300, sid,
    iss: 'gathos-api', aud: 'gathos-admin:test_', session_version: 0,
  });
  const access = message + '.' + crypto.sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url');
  let calls = 0;
  let status = 204;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.example.test/api/admin/refresh');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers.cookie, '__Host-test_gathos_admin_refresh=' + old);
    assert.equal(opts.headers['x-gathos-refresh'], '1');
    calls++;
    const result = new Response(null, { status });
    result.headers.append('set-cookie', '__Host-test_gathos_admin_session=' + access + '; HttpOnly; Secure; Path=/; SameSite=Strict');
    result.headers.append('set-cookie', '__Host-test_gathos_admin_refresh=' + next + '; HttpOnly; Secure; Path=/; SameSite=Strict');
    return result;
  });
  const request = (path = '/private', cookie = '', origin = process.env.APP_ORIGIN) =>
    new NextRequest(process.env.APP_ORIGIN + path, { method: 'POST', headers: {
      origin, cookie: 'unrelated=abc; __Host-test_gathos_admin_refresh=' + old + cookie,
    } });
  const a = request(), b = request();
  const results = await Promise.all([browserSession(a), browserSession(b)]);
  assert.equal(calls, 1);
  for (const result of results) assert.equal(result.length, 2);
  for (const req of [a, b]) {
    assert.equal(req.cookies.get('__Host-test_gathos_admin_session').value, access);
    assert.equal(req.cookies.has('__Host-test_gathos_admin_refresh'), false);
  }
  for (const path of ['/api/backend/api/admin/logout', '/api/backend/api/admin/mfa/verify', '/api/backend/api/admin/login']) {
    const req = request(path);
    assert.deepEqual(await browserSession(req), []);
    assert.equal(req.cookies.get('__Host-test_gathos_admin_refresh').value, old);
  }
  assert.deepEqual(await browserSession(request('/private', '; __Host-test_gathos_admin_session=' + access)), []);
  assert.deepEqual(await browserSession(request('/private', '', 'https://untrusted.example')), []);
  assert.equal(calls, 1);
  status = 401;
  assert.deepEqual(await browserSession(request()), []);
  for (status of [409, 503]) {
    const result = await browserSession(request());
    assert.equal(result.status, 503);
    assert.equal(result.headers.get('set-cookie'), null);
  }
});

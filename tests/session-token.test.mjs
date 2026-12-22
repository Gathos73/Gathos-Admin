import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { verifySession } from '../lib/session-token.ts';

const secret = 'test-only-secret';
const payload = { userId: 'user-1', email: 'test@example.com', iat: 100, exp: 200 };
function token(value, key = secret) {
  // Preserve whitespace: FastAPI signs the raw JSON string, not reserialized JSON.
  const data = JSON.stringify(value, null, 2);
  return Buffer.from(JSON.stringify({ data, signature: createHmac('sha256', key).update(data).digest('hex') })).toString('base64url');
}
test('rejects legacy shared sessions even with a valid signature', () => {
  assert.equal(verifySession(token(payload), 150), null);
  assert.equal(verifySession(token(payload), 200), null);
  assert.equal(verifySession(token(payload), 150), null);
  assert.equal(verifySession(token(payload), 150), null);
});
test('rejects tampering, malformed envelopes, and invalid claims', () => {
  const envelope = JSON.parse(Buffer.from(token(payload), 'base64url').toString());
  envelope.data = envelope.data.replace('user-1', 'user-2');
  assert.equal(verifySession(Buffer.from(JSON.stringify(envelope)).toString('base64url'), 150), null);
  for (const value of [null, [], {}, { ...payload, exp: true }, { ...payload, exp: 100 }, { ...payload, iat: null }, { ...payload, userId: '' }]) {
    assert.equal(verifySession(token(value), 150), null);
  }
  for (const value of ['', 'invalid', 'a'.repeat(17000)]) assert.equal(verifySession(value, 150), null);
});

test('JWT identity is audience-bound and never carries authorization', (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const original = process.env.BROWSER_JWT_PUBLIC_KEY;
  process.env.BROWSER_JWT_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  t.after(() => {
    if (original === undefined) delete process.env.BROWSER_JWT_PUBLIC_KEY;
    else process.env.BROWSER_JWT_PUBLIC_KEY = original;
  });
  const sub = '11111111-1111-4111-8111-111111111111';
  const claims = { sub, userId: sub, email: 'user@example.test', iat: 100, mfa: true, exp: 400, sid: 's'.repeat(43),
    iss: 'gathos-api', aud: 'gathos-admin:' + (process.env.COOKIE_PREFIX || ''), session_version: 0, is_superuser: true };
  const encoded = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  function signed(changes = {}, alg = 'RS256', typ = 'gathos-admin+jwt') {
    const message = encoded({ typ, alg }) + '.' + encoded({ ...claims, ...changes });
    return message + '.' + sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url');
  }
  assert.equal(verifySession(signed(), 150).userId, sub);
  assert.equal(verifySession(signed({}, 'RS256', 'gathos-access+jwt'), 150), null);
  assert.equal(verifySession(signed(), 150).is_superuser, undefined);
  for (const changes of [{ aud: 'other' }, { iss: 'other' }, { sub: 'other' }, { sid: 'x' },
    { session_version: -1 }, { exp: 401 }, { mfa: false }, { mfa: undefined }, { iat: 151 }]) {
    assert.equal(verifySession(signed(changes), 150), null);
  }
  assert.equal(verifySession(signed(), 1000), null);
  assert.equal(verifySession(signed({}, 'none'), 150), null);
  assert.equal(verifySession(signed({}, 'RS256', 'JWT'), 150), null);
  assert.equal(verifySession(signed().slice(0, -4) + 'bad!', 150), null);
  delete process.env.BROWSER_JWT_PUBLIC_KEY;
  assert.equal(verifySession(signed(), 150), null);
});

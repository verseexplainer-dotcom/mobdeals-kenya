import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account } from '../../server/account/handler.ts';

const origin = 'https://shop.mobdeals.co.ke';
const env = {
  INVENTORY_ENABLED: 'true', CONTACT_HMAC_KEY: 'x'.repeat(32), SUPABASE_URL: 'https://test.invalid',
  PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service-secret',
  RESEND_API_KEY: 'resend-secret', RESEND_FROM: 'test@example.com', ACCOUNTS_ENABLED: 'true',
  ORDER_EVENT_SECRET: 'o'.repeat(32)
};
const user = { id: '4c6820bb-0123-4311-bb0b-a6826e976600', email: 'buyer@example.com', email_confirmed_at: 'today' };

function fixture({ allowed = true, mailStatus = 200, authStatus = 200 } = {}) {
  const mail = [];
  const calls = [];
  const post = (body, headers = {}) => account(new Request(origin + '/api/account', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  }), env, 'trace', async (url, init) => {
    calls.push(url);
    if (url.endsWith('/inventory_latest')) return Response.json([]);
    if (url.includes('/rpc/')) {
      assert(!init.body.includes(user.email));
      return Response.json({ allowed, turns: 1, gemini: false });
    }
    if (url === 'https://api.resend.com/emails') {
      assert.equal(init.headers.Authorization, 'Bearer resend-secret');
      mail.push({ ...JSON.parse(init.body), key: init.headers['Idempotency-Key'] });
      return Response.json({ id: 'receipt' }, { status: mailStatus });
    }
    if (url.endsWith('/admin/generate_link')) {
      assert.equal(init.headers.apikey, 'service-secret');
      return Response.json({ email: user.email, email_otp: '012345', hashed_token: 'private' });
    }
    if (url.endsWith('/verify')) {
      assert.equal(init.headers.apikey, 'anon');
      assert.equal(JSON.parse(init.body).token, '012345');
      return Response.json({ user, expires_in: 3600, access_token: 'session', refresh_token: 'sensitive' }, { status: authStatus });
    }
    if (url.endsWith('/user')) assert.equal(init.headers.Authorization, 'Bearer session');
    return Response.json(user);
  });
  return { post, mail, calls };
}

test('signup, verification, session, catalogue order summary, logout', async () => {
  const { post, mail } = fixture();
  const email = user.email;
  const result = await post({ action: 'code', email });
  assert.deepEqual(await result.json(), { sent: true });
  assert.match(mail[0].text, /012345/);
  const verified = await post({ action: 'verify', email, code: '012345' });
  assert.deepEqual(await verified.json(), { email });
  const cookie = verified.headers.get('set-cookie');
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
  const headers = { cookie: cookie.split(';')[0] };
  assert.deepEqual(await (await post({ action: 'session' }, headers)).json(), { email });
  const order = { action: 'summary', email: 'other@example.org', items: [
    { slug: 'hp-elitebook-840-g6-8th-gen', quantity: 2, price: 1 }
  ] };
  assert.equal((await post(order)).status, 401);
  assert.equal((await post(order, headers)).status, 200);
  assert.deepEqual(mail[1].to, [email]);
  assert.match(mail[1].text, /KES 57,000/);
  assert.match((await post({ action: 'logout' }, headers)).headers.get('set-cookie'), /Max-Age=0/);
});

test('only authenticated server events can send idempotent fulfilment notifications', async () => {
  const { post, mail } = fixture();
  const body = { action: 'update', reference: 'MD-123', userId: user.id, status: 'dispatched' };
  assert.equal((await post(body)).status, 403);
  const headers = { authorization: 'Bearer ' + env.ORDER_EVENT_SECRET };
  assert.equal((await post({ ...body, status: 'custom' }, headers)).status, 400);
  for (let i = 0; i < 2; i++) assert.equal((await post(body, headers)).status, 200);
  assert.match(mail[0].text, /dispatched/);
  assert.equal(mail[0].key, mail[1].key);
});

test('reject cross-origin, rate-limited, invalid code and mail provider failures safely', async () => {
  const body = { action: 'code', email: user.email };
  const denied = fixture({ allowed: false });
  assert.equal((await denied.post(body, { origin: 'https://example.org' })).status, 403);
  assert.equal((await denied.post(body)).status, 429);
  assert.equal(denied.calls.length, 1);
  const error = await fixture({ mailStatus: 429 }).post(body);
  assert.equal(error.status, 503);
  assert(!/012345|secret|receipt/.test(await error.text()));
  const invalid = await fixture({ authStatus: 403 }).post({ ...body, action: 'verify', code: '012345' });
  assert.equal(invalid.status, 401);
  assert.equal(invalid.headers.get('set-cookie'), null);
});

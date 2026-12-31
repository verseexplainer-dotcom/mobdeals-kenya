import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inventory } from '../../admin/functions/api/inventory.ts';
import { liveCatalog, saveInventory } from '../../server/inventory/catalog.ts';
import { getCatalogProductBySlug } from '../../server/chat/catalog.ts';
import { orderSummary } from '../../server/account/mail.ts';

const origin = 'https://admin.mobdeals.co.ke';
const owner = 'owner@example.org';
const env = {
  ADMIN_EMAIL: owner, ACCOUNTS_ENABLED: 'true', SUPABASE_URL: 'https://mock.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'service', PUBLIC_SUPABASE_ANON_KEY: 'anon',
  CONTACT_HMAC_KEY: 'x'.repeat(32), RESEND_API_KEY: 'mail', RESEND_FROM: 'test@example.org'
};
const slug = 'hp-elitebook-840-g6-8th-gen';
const edit = { action: 'save', slug, priceKes: 27000, inStock: false, revision: 0 };
const post = (body, backend, headers = {}, hostname = origin) => inventory(new Request(hostname + '/api/inventory', {
  method: 'POST', headers: { origin, 'Content-Type': 'application/json', cookie: '__Host-mobdeals=session', ...headers },
  body: JSON.stringify(body)
}), env, backend);

test('admin rejects unsigned, cross-origin, wrong host, and non-owner requests before writing', async () => {
  let calls = 0;
  const other = async () => {
    calls++;
    return Response.json({ email: 'other@example.org', id: 'other', email_confirmed_at: 'today' });
  };
  assert.equal((await post(edit, other, { cookie: '' })).status, 401);
  assert.equal((await post(edit, other, { origin: 'https://shop.mobdeals.co.ke' })).status, 403);
  assert.equal((await post(edit, other, {}, 'https://mobdeals-admin.pages.dev')).status, 403);
  assert.equal((await post({ action: 'code', email: 'other@example.org' }, other)).status, 403);
  assert.equal((await post({ action: 'update' }, other)).status, 400);
  assert.equal(calls, 0);
  assert.equal((await post({ ...edit, email: owner }, other)).status, 401);
  assert.equal(calls, 1);
});

test('invalid or unknown edits never reach the database', async () => {
  for (const invalid of [{ priceKes: 0 }, { priceKes: -3 }, { priceKes: 0.5 }, { priceKes: '100' },
    { priceKes: 2147483648 }, { slug: 'not-in-shop' }, { inStock: 'false' }, { revision: -1 }]) {
    assert.equal(await saveInventory(env, { ...edit, ...invalid }, () => assert.fail()), 400);
  }
});

test('verified owner saves, stale updates conflict, and only confirmed saves succeed', async () => {
  let revision = 0;
  const backend = async (url, init) => {
    if (url.endsWith('/user')) {
      assert.equal(init.headers.Authorization, 'Bearer session');
      return Response.json({ email: owner, id: 'owner', email_confirmed_at: 'today' });
    }
    assert.equal(url, env.SUPABASE_URL + '/rest/v1/rpc/inventory_save');
    assert.equal(init.headers.apikey, 'service');
    assert.deepEqual(JSON.parse(init.body), { item_slug: slug, expected_revision: 0, amount: 27000, available: false });
    return Response.json(revision++ === 0 ? 1 : null);
  };
  const saved = await post(edit, backend);
  assert.equal(saved.status, 200);
  assert.equal(saved.headers.get('cache-control'), 'no-store');
  assert.equal((await post(edit, backend)).status, 409);
  assert.equal((await post(edit, async () => { throw Error('private'); })).status, 503);
});

test('live edits override imports without mutating the shared catalogue or quoting unavailable items', async () => {
  const base = getCatalogProductBySlug(slug);
  const latest = await liveCatalog(env, async () => Response.json([
    { slug, price_kes: 27000, in_stock: false, revision: 1, edited_at: '2026-12-28T00:00:00Z' }
  ]));
  const changed = latest.products.find(p => p.slug === slug);
  assert.equal(changed.priceKes, 27000);
  assert.equal(changed.inStock, false);
  assert.equal(base.priceKes, 28500);
  assert.equal(base.inStock, true);
  assert.equal(orderSummary([{ slug, quantity: 1 }], latest.products), null);
  assert.match(orderSummary([{ slug, quantity: 2 }], [{ ...changed, inStock: true }]), /54,000/);
});

test('a restricted backend pauses sign-in and edits without leaking provider details or sending mail', async () => {
  for (const body of [{action:'code', email:owner}, {action:'verify', email:owner, code:'123456'}, edit]) {
    let requests = 0;
    const response = await post(body, async url => {
      assert.ok(url.startsWith(env.SUPABASE_URL + '/'));
      requests++;
      return new Response('private account details', {status:402});
    });
    assert.equal(requests, 1);
    assert.equal(response.status, 503);
    const error = await response.json();
    assert.equal(error.code, 'service_restricted');
    assert.match(error.message, /usage limit/);
    assert.doesNotMatch(error.message, /private/);
  }
});

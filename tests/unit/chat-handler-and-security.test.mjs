import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onRequest as apiMiddleware } from '../../functions/api/_middleware.ts';
import { handleChatRequest } from '../../server/chat/handler.ts';
import { issueChatSessionToken, verifyChatSessionToken } from '../../server/chat/session.ts';
import { verifyTurnstileToken } from '../../server/chat/turnstile.ts';
import { getClientIpPrefix, isAllowedHost, isAllowedOriginHeader } from '../../server/http/security.ts';

function baseEnv(overrides = {}) {
  return {
    SHOP_ORIGIN: 'https://shop.mobdeals.co.ke',
    ALLOW_PREVIEW_ORIGIN: 'false',
    CHAT_ENABLED: 'true',
    GEMINI_API_KEY: 'gemini-key',
    AI: { run: async () => { throw Error('Disabled'); } },
    SUPABASE_URL: 'https://local.test',
    SUPABASE_SERVICE_ROLE_KEY: 'local-test',
    TURNSTILE_SECRET_KEY: 'turnstile-secret-test',
    PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAAATEST',
    CHAT_SESSION_SECRET: 's'.repeat(32),
    CONTACT_HMAC_KEY: 'k'.repeat(32),
    ...overrides
  };
}

test('security helpers enforce shop host allowlist, origin rules, and masked IP prefixes', () => {
  const prodEnv = baseEnv();
  assert.equal(isAllowedHost('shop.mobdeals.co.ke', prodEnv), true);
  assert.equal(isAllowedHost('mobdeals.co.ke', prodEnv), false);
  assert.equal(isAllowedHost('abc123.mobdeals-kenya.pages.dev', prodEnv), false);
  assert.equal(isAllowedHost('abc123.mobdeals-kenya.pages.dev', baseEnv({ ALLOW_PREVIEW_ORIGIN: 'true' })), true);

  assert.equal(isAllowedOriginHeader('https://shop.mobdeals.co.ke', prodEnv), true);
  assert.equal(isAllowedOriginHeader('http://shop.mobdeals.co.ke', prodEnv), false);
  assert.equal(isAllowedOriginHeader('https://evil.example', prodEnv), false);

  const ipv4Req = new Request('https://shop.mobdeals.co.ke/api/chat', {
    headers: { 'cf-connecting-ip': '197.232.14.88' }
  });
  assert.equal(getClientIpPrefix(ipv4Req), '197.232.14.0/24');

  const ipv6Req = new Request('https://shop.mobdeals.co.ke/api/chat', {
    headers: { 'cf-connecting-ip': '2001:db8:85a3:0:0:8a2e:370:7334' }
  });
  assert.equal(getClientIpPrefix(ipv6Req), '2001:db8:85a3:0::/64');
});

test('chat session tokens bind to IP prefix and expire cleanly', async () => {
  const nowMs = 1_700_000_000_000;
  const issued = await issueChatSessionToken({
    chatSessionSecret: 'secret-a',
    contactHmacKey: 'secret-b',
    ipPrefix: '197.232.14.0/24',
    nowMs
  });

  const valid = await verifyChatSessionToken({
    token: issued.token,
    chatSessionSecret: 'secret-a',
    contactHmacKey: 'secret-b',
    ipPrefix: '197.232.14.0/24',
    nowMs: nowMs + 60_000
  });
  assert.equal(valid?.sid, issued.payload.sid);

  const wrongIp = await verifyChatSessionToken({
    token: issued.token,
    chatSessionSecret: 'secret-a',
    contactHmacKey: 'secret-b',
    ipPrefix: '197.232.15.0/24',
    nowMs: nowMs + 60_000
  });
  assert.equal(wrongIp, null);

  const expired = await verifyChatSessionToken({
    token: issued.token,
    chatSessionSecret: 'secret-a',
    contactHmacKey: 'secret-b',
    ipPrefix: '197.232.14.0/24',
    nowMs: nowMs + 31 * 60_000
  });
  assert.equal(expired, null);

  const tampered = `${issued.token.slice(0, -1)}${issued.token.endsWith('A') ? 'B' : 'A'}`;
  assert.equal(
    await verifyChatSessionToken({
      token: tampered,
      chatSessionSecret: 'secret-a',
      contactHmacKey: 'secret-b',
      ipPrefix: '197.232.14.0/24',
      nowMs: nowMs + 1000
    }),
    null
  );
});

test('verifyTurnstileToken checks success, hostname, and action', async () => {
  const ok = await verifyTurnstileToken({
    token: 'tok-123',
    secretKey: 'sec',
    expectedHostnames: ['shop.mobdeals.co.ke'],
    expectedAction: 'chat_assistant',
    fetchImpl: async () =>
      new Response(JSON.stringify({ success: true, hostname: 'shop.mobdeals.co.ke', action: 'chat_assistant' }), {
        status: 200
      })
  });
  assert.equal(ok.ok, true);

  const badHost = await verifyTurnstileToken({
    token: 'tok-123',
    secretKey: 'sec',
    expectedHostnames: ['shop.mobdeals.co.ke'],
    expectedAction: 'chat_assistant',
    fetchImpl: async () =>
      new Response(JSON.stringify({ success: true, hostname: 'evil.example', action: 'chat_assistant' }), {
        status: 200
      })
  });
  assert.equal(badHost.ok, false);
  assert.equal(badHost.reason, 'hostname_mismatch');

  const badAction = await verifyTurnstileToken({
    token: 'tok-123',
    secretKey: 'sec',
    expectedHostnames: ['shop.mobdeals.co.ke'],
    expectedAction: 'chat_assistant',
    fetchImpl: async () =>
      new Response(JSON.stringify({ success: true, hostname: 'shop.mobdeals.co.ke', action: 'other' }), {
        status: 200
      })
  });
  assert.equal(badAction.ok, false);
  assert.equal(badAction.reason, 'action_mismatch');
});

test('API middleware blocks non-shop hosts and cross-site POSTs', async () => {
  const wrongHost = await apiMiddleware({
    request: new Request('https://mobdeals.co.ke/api/capabilities'),
    env: baseEnv(),
    params: {},
    data: {},
    waitUntil() {},
    async next() {
      return new Response('ok');
    }
  });
  assert.equal(wrongHost.status, 404);

  const crossSite = await apiMiddleware({
    request: new Request('https://shop.mobdeals.co.ke/api/chat', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' }
    }),
    env: baseEnv(),
    params: {},
    data: {},
    waitUntil() {},
    async next() {
      return new Response('ok');
    }
  });
  assert.equal(crossSite.status, 403);
});

function chat({ env = baseEnv(), session, allowed = true, gemini = true, upstream, verify = true, quotaStatus = 200 }) {
  return handleChatRequest({
    request: new Request('https://shop.mobdeals.co.ke/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Chat-Session': session || '' },
      body: JSON.stringify({
        turnstileToken: session ? undefined : 'first',
        messages: [{ role: 'user', content: 'HP EliteBook 840 G6 price me@example.com' }]
      })
    }),
    env, traceId: 'chat',
    fetchImpl: async (url, init) => {
      if (url.includes('turnstile')) {
        assert(!session);
        return Response.json({ success: verify, action: 'chat_assistant', hostname: 'shop.mobdeals.co.ke' });
      }
      if (url.includes('/rpc/reserve_shop_usage')) {
        return Response.json({ allowed, turns: session ? 2 : 1, gemini }, { status: quotaStatus });
      }
      return upstream(url, init);
    }
  });
}

test('Gemini receives bounded, redacted messages and product grounding. Signed session skips Turnstile', async () => {
  const upstream = (url, init) => {
    assert(url.startsWith('https://generativelanguage.googleapis.com/'));
    assert(!url.includes('gemini-key'));
    assert.equal(init.headers['x-goog-api-key'], 'gemini-key');
    const body = JSON.parse(init.body);
    assert.match(body.systemInstruction.parts[0].text, /KES 28,500/);
    assert(!JSON.stringify(body.contents).includes('me@example.com'));
    assert.equal(body.generationConfig.maxOutputTokens, 320);
    return Response.json({ candidates: [{ content: { parts: [{ text: 'KES 28,500' }] } }] });
  };
  const first = await chat({ upstream });
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const session = first.headers.get('x-chat-session');
  assert(session);
  const reply = await first.text();
  assert.match(reply, /event: products/);
  assert.match(reply, /"text":"KES 28,500"/);
  assert.match(reply, /event: done/);
  assert.match(await (await chat({ upstream, session })).text(), /"turnsRemaining":6/);
});

test('rate limit, provider error, timeout, malformed and empty replies each use Workers AI once', async () => {
  for (const failure of [
    () => new Response(null, { status: 429 }),
    () => new Response(null, { status: 503 }),
    () => { throw new DOMException('timeout', 'TimeoutError'); },
    () => { throw Error('offline'); },
    () => new Response('{'),
    () => Response.json({ candidates: [] })
  ]) {
    let calls = 0;
    const env = baseEnv({ AI: { run: async (model, input) => {
      calls++;
      assert.match(model, /granite/);
      assert.equal(input.messages[0].role, 'system');
      assert(!JSON.stringify(input).includes('me@example.com'));
      return { choices: [{ message: { content: 'Cloudflare reply' } }] };
    } } });
    const result = await (await chat({ env, upstream: failure })).text();
    assert.equal(calls, 1);
    assert.match(result, /Cloudflare reply/);
    assert.equal(result.match(/event: delta/g).length, 1);
  }
});

test('quota and security failures stop before inference, depleted primary skips Gemini', async () => {
  let calls = 0;
  const upstream = () => { calls++; throw Error('private error'); };
  for (const [opts, status] of [
    [{ env: baseEnv({ AI: undefined }) }, 503],
    [{ verify: false }, 403], [{ allowed: false }, 429], [{ quotaStatus: 500 }, 503]
  ]) assert.equal((await chat({ ...opts, upstream })).status, status);
  assert.equal(calls, 0);
  const failed = await (await chat({ gemini: false, upstream })).text();
  assert.equal(calls, 0);
  assert.match(failed, /event: error/);
  assert(!failed.includes('private error'));
});

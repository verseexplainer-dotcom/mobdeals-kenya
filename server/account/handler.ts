import { storefrontCatalog } from '../inventory/catalog.ts';
import { readObject } from '../http/body.ts';
import { capabilities, type PagesEnv } from '../http/runtime.ts';
import { constantTimeEqual } from '../http/security.ts';
import { errorResponse, jsonResponse } from '../http/response.ts';
import { reserve } from '../chat/rate-limit.ts';
import { orderSummary, sendEmail } from './mail.ts';

const sessionName = '__Host-mobdeals';
const cookie = (token: string, age: number) =>
  sessionName + '=' + token + '; Path=/; Max-Age=' + age + '; Secure; HttpOnly; SameSite=Strict';
const updates = {
  confirmed: 'Your order has been confirmed.',
  ready: 'Your order is ready for collection.',
  dispatched: 'Your order has been dispatched.',
  cancelled: 'Your order has been cancelled.'
};

export async function account(request: Request, env: PagesEnv, traceId: string, fetchImpl = fetch) {
  const fail = (status: number, code: string, message: string) => errorResponse(status, code, message, traceId);
  const ok = (data: object, session?: string) => jsonResponse(data, 200, traceId, session ? { 'Set-Cookie': session } : {});
  const limited = () => fail(429, 'rate_limited', 'Too many requests. Please wait and try again later.');
  const invalid = () => fail(400, 'invalid_request', 'Check your details and try again.');
  const unavailable = () => fail(503, 'unavailable', 'Service temporarily unavailable. Please try again later.');
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mobdeals=([\w.-]+)(?:;|$)/)?.[1];
  const body = await readObject(request, 8192);
  if (!body) return invalid();
  const { action } = body;
  const event = action === 'update';
  if (event) {
    const secret = env.ORDER_EVENT_SECRET;
    if (!secret || secret.length < 32 || !constantTimeEqual(request.headers.get('authorization') ?? '', 'Bearer ' + secret)) {
      return fail(403, 'forbidden', 'Unauthorized notification.');
    }
  } else if (request.headers.get('origin') !== new URL(request.url).origin) {
    return fail(403, 'forbidden', 'Invalid request origin.');
  }

  const auth = (path: string, payload?: object, userToken?: string) => {
    const key = path.startsWith('admin/') ? env.SUPABASE_SERVICE_ROLE_KEY! : env.PUBLIC_SUPABASE_ANON_KEY!;
    return fetchImpl(env.SUPABASE_URL + '/auth/v1/' + path, {
      method: payload ? 'POST' : 'GET',
      headers: { apikey: key, Authorization: 'Bearer ' + (userToken || key), 'Content-Type': 'application/json' },
      body: payload && JSON.stringify(payload),
      signal: AbortSignal.timeout(4500)
    });
  };
  if (action === 'logout') {
    if (token && capabilities(env).accountsEnabled) await auth('logout?scope=local', {}, token).catch(() => null);
    return ok({ signedOut: true }, cookie('', 0));
  }
  if (!capabilities(env).accountsEnabled) return unavailable();
  try {
    if (action === 'code' || action === 'verify') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) return invalid();
      if (action === 'verify' && (typeof body.code !== 'string' || !/^\d{6,10}$/.test(body.code))) return invalid();
      if (!(await reserve(env, request, action, email, fetchImpl)).allowed) return limited();
      if (action === 'code') {
        // GoTrue returns a signup OTP for new users and a sign-in OTP for returning users.
        const response = await auth('admin/generate_link', { type: 'magiclink', email });
        if (response.status === 429) return limited();
        if (!response.ok) return unavailable();
        const link = await response.json() as { email_otp: string; hashed_token: string; email: string };
        if (!link.hashed_token || !/^\d{6,10}$/.test(link.email_otp) || link.email !== email) return unavailable();
        await sendEmail(env, email, 'Verify your MobDeals Kenya account',
          'Your one-time MobDeals code is ' + link.email_otp +
          '. Enter it on the account page to verify your email and sign in. Never share this code. If you did not request it, ignore this email.',
          'verify:' + link.hashed_token, fetchImpl);
        return ok({ sent: true });
      }
      const response = await auth('verify', { type: 'email', email, token: body.code });
      if (response.status === 429) return limited();
      if (response.status >= 500) return unavailable();
      if (!response.ok) return fail(401, 'invalid_code', 'Code invalid or expired. Try again or request a new code.');
      const data = await response.json() as {
        access_token: string; expires_in: number; user: { email: string; email_confirmed_at: string }
      };
      if (!data.access_token || !data.user?.email_confirmed_at || data.user.email !== email ||
          !Number.isInteger(data.expires_in) || data.expires_in <= 0) return unavailable();
      return ok({ email }, cookie(data.access_token, Math.min(data.expires_in, 3600)));
    }

    if (!event && action !== 'session' && action !== 'summary') return invalid();
    if (!event && !token) return action === 'session' ? ok({ email: null }) :
      fail(401, 'signed_out', 'Sign in to receive an email copy.');
    const { userId, reference, status } = body;
    if (event && (typeof userId !== 'string' || !/^[a-f0-9-]{36}$/i.test(userId) ||
        typeof reference !== 'string' || !/^[a-z0-9-]{3,48}$/i.test(reference) ||
        typeof status !== 'string' || !Object.hasOwn(updates, status))) return invalid();

    // Only Supabase can supply the recipient, including for trusted fulfilment events.
    const response = event ? await auth('admin/users/' + userId) : await auth('user', undefined, token);
    if (!event && [401, 403].includes(response.status)) {
      return action === 'session' ? ok({ email: null }, cookie('', 0)) :
        fail(401, 'signed_out', 'Sign in to receive an email copy.');
    }
    if (!response.ok) return unavailable();
    const user = await response.json() as { email: string; id: string; email_confirmed_at: string };
    if (!user.id || !user.email || !user.email_confirmed_at) return unavailable();
    if (action === 'session') return ok({ email: user.email });
    const text = event ? 'MobDeals order ' + reference + '\n\n' + updates[status as keyof typeof updates] +
      '\n\nQuestions? Contact support@mobdeals.co.ke.' : orderSummary(body.items, (await storefrontCatalog(env, fetchImpl)).products);
    if (!text) return invalid();
    if (!(await reserve(env, request, 'order', user.id, fetchImpl)).allowed) return limited();
    await sendEmail(env, user.email, event ? 'MobDeals order ' + reference : 'Your MobDeals order request',
      text, event ? 'order:' + reference + ':' + status : 'summary:' + text + ':' + Math.floor(Date.now() / 600000), fetchImpl);
    return ok({ sent: true });
  } catch {
    return unavailable();
  }
}

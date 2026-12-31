import { access, emailAddress } from '../../../server/inventory/permissions.ts';
import { operations } from '../../../server/inventory/operations.ts';
import { account } from '../../../server/account/handler.ts';
import { readObject } from '../../../server/http/body.ts';
import { jsonResponse } from '../../../server/http/response.ts';
import type { PagesContext, PagesEnv } from '../../../server/http/runtime.ts';
import { liveCatalog, saveInventory } from '../../../server/inventory/catalog.ts';

const origin = 'https://admin.mobdeals.co.ke';

export async function inventory(request: Request, env: PagesEnv & { ADMIN_EMAIL?: string }, fetchImpl = fetch) {
  const trace = crypto.randomUUID();
  const reply = (status: number, data: object = {}) => jsonResponse(data, status, trace);
  if (new URL(request.url).origin !== origin || request.headers.get('origin') !== origin ||
      request.method !== 'POST' || request.headers.get('sec-fetch-site') === 'cross-site') return reply(403);
  const owner = env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!owner) return reply(503);
  const managed = env.CATALOGUE_ENABLED === 'true';
  const body = await readObject(request, managed ? 1100000 : 2048);
  if (!body) return reply(400);

  // Reuse the shop's verified email flow, rate limits and host-only HttpOnly
  // cookie. Never forward arbitrary customer-account actions from this host.
  const restricted = () => reply(503, {
    code: 'service_restricted',
    message: 'Admin access is temporarily paused because the service reached its usage limit. Try again after service is restored.'
  });
  const auth = async (payload: Record<string, unknown>) => {
    let paused = false;
    const result = await account(new Request(request.url, {
      method: 'POST', headers: { origin, 'Content-Type': 'application/json',
        cookie: request.headers.get('cookie') ?? '',
        'cf-connecting-ip': request.headers.get('cf-connecting-ip') ?? '' },
      body: JSON.stringify(payload)
    }), env, trace, async (input, init) => {
      const response = await fetchImpl(input, init);
      if (response.status === 402 && typeof input === 'string' && input.startsWith(env.SUPABASE_URL + '/')) paused = true;
      return response;
    });
    return paused && payload.action !== 'logout' ? restricted() : result;
  };
  try {
    const { action } = body;
    if (action === 'logout') return await auth({ action });
    if (action === 'code' || action === 'verify') {
      const email=emailAddress(body.email);
      if (!await access(env,owner,email,action,fetchImpl)) return reply(403);
      return await auth({ action, email, code: body.code });
    }
    if (!managed && action !== 'list' && action !== 'save') return reply(400);
    const session = await auth({ action: 'session' });
    if (!session.ok) return session;
    const actor=emailAddress((await session.json() as {email?: string}).email);
    const role=await access(env,owner,actor,action,fetchImpl);
    if (!role) return reply(401);
    if (managed) {
      const { status, data } = await operations(env, body, actor, fetchImpl, role);
      return reply(status, data);
    }
    if (action === 'save') return reply(await saveInventory(env, body, fetchImpl));
    const { products } = await liveCatalog(env, fetchImpl);
    return reply(200, { products: products.map(({ slug, name, id, category, condition, specsSummary, priceKes, inStock, revision, updated }) =>
      ({ slug, name, id, category, condition, priceKes, inStock, revision, updated,
        display: specsSummary.find(spec => spec.startsWith('Display: '))?.slice(9) })) });
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 402) return restricted();
    if (managed && error instanceof Error && 'status' in error && [400,409].includes(Number(error.status))) return reply(Number(error.status));
    return reply(503);
  }
}

export function onRequestPost({ request, env }: PagesContext) {
  return inventory(request, env);
}

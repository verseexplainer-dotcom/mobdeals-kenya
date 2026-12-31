// Run from a trusted local checkout. Never print provider bodies, keys or business records.
import { env } from 'node:process';

const base = 'https://ridybxgofpsalqemivvq.supabase.co';
const admin = 'https://admin.mobdeals.co.ke';
const shop = 'https://shop.mobdeals.co.ke';
if (env.PUBLIC_SUPABASE_URL?.replace(/\/$/, '') !== base ||
    !env.PUBLIC_SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) {
  throw Error('Check the MobDeals Supabase project URL and local credentials.');
}

async function check(label, url, options, validate) {
  try {
    const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (await validate(response)) {
      console.log(label, 'OK');
      return;
    }
    console.error(label, 'unavailable', response.status, response.status === 402 ? '(project restricted)' : '');
  } catch {
    console.error(label, 'request failed');
  }
  process.exitCode = 1;
}

await check('Admin session protection', admin + '/api/inventory', {
  method: 'POST', headers: { origin: admin, 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'list' })
}, r => r.status === 401);
await check('Supabase Auth', base + '/auth/v1/health', {
  headers: { apikey: env.PUBLIC_SUPABASE_ANON_KEY }
}, r => r.ok);
const key = env.SUPABASE_SERVICE_ROLE_KEY;
for (const [name, valid] of [
  ['catalogue_changes', Array.isArray],
  ['document_settings', data => Number.isInteger(data?.revision)]
]) {
  await check(name, base + '/rest/v1/rpc/' + name, {
    method:'POST', body:'{}',
    headers: { apikey:key, Authorization:'Bearer ' + key, 'Content-Type':'application/json' }
  }, async r => r.ok && valid(await r.json()));
}
await check('Live shop inventory', shop + '/api/inventory', {}, async r => {
  if (!r.ok) return false;
  const data = await r.json();
  if (data?.snapshotDate) console.warn('Shop is serving saved offers. Keep the existing shop reader enabled.');
  return Array.isArray(data) && data.length > 0;
});

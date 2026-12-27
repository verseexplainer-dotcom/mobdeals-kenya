import { getClientIpPrefix, hmacSha256Hex } from '../http/security.ts';
import type { PagesEnv } from '../http/runtime.ts';

type Action = 'chat' | 'code' | 'verify' | 'order';
export interface Reservation {
  allowed: boolean;
  turns: number;
  gemini: boolean;
}

// Reserve before any provider call. Failed attempts still count against free quotas.
export async function reserve(env: PagesEnv, request: Request, action: Action, subject: string,
  fetchImpl = fetch): Promise<Reservation> {
  const key = env.CONTACT_HMAC_KEY!;
  const [network, identity] = await Promise.all([
    hmacSha256Hex(key, 'ip:' + getClientIpPrefix(request)),
    hmacSha256Hex(key, action + ':' + subject)
  ]);
  const service = env.SUPABASE_SERVICE_ROLE_KEY!;
  const response = await fetchImpl(env.SUPABASE_URL + '/rest/v1/rpc/reserve_shop_usage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: service, Authorization: 'Bearer ' + service },
    body: JSON.stringify({ operation: action, network_hash: network, subject_hash: identity }),
    signal: AbortSignal.timeout(3500)
  });
  if (!response.ok) throw new Error('Quota service unavailable');
  const result = await response.json() as Reservation;
  if (typeof result?.allowed !== 'boolean' || typeof result.gemini !== 'boolean' || !Number.isInteger(result.turns)) {
    throw new Error('Invalid quota response');
  }
  return result;
}

import { account } from '../../server/account/handler.ts';
import type { PagesContext } from '../../server/http/runtime.ts';

export function onRequestPost({ request, env, data }: PagesContext) {
  return account(request, env, String(data.traceId));
}

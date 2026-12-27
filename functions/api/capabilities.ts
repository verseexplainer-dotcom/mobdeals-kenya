import { capabilities } from '../../server/http/runtime.ts';
import { jsonResponse } from '../../server/http/response.ts';
import type { PagesContext } from '../../server/http/runtime.ts';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const traceId = typeof context.data.traceId === 'string' ? context.data.traceId : crypto.randomUUID();
  return jsonResponse(capabilities(context.env), 200, traceId);
}

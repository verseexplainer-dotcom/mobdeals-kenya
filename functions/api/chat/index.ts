import { handleChatRequest } from '../../../server/chat/handler.ts';
import type { PagesContext } from '../../../server/http/runtime.ts';

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const traceId = typeof context.data.traceId === 'string' ? context.data.traceId : crypto.randomUUID();
  return handleChatRequest({
    request: context.request,
    env: context.env,
    traceId
  });
}

import { storefrontCatalog } from '../inventory/catalog.ts';
import { getPolicyIndex } from './catalog.ts';
import { capabilities, type PagesEnv } from '../http/runtime.ts';
import { readObject } from '../http/body.ts';
import { answer } from './providers.ts';
import { reserve } from './rate-limit.ts';
import { errorResponse, logServerEvent, baseSecurityHeaders } from '../http/response.ts';
import {
  getClientIpPrefix,
  getExpectedTurnstileHostnames,
  isAllowedOriginHeader
} from '../http/security.ts';
import { groundCatalogAndPolicies } from './grounding.ts';
import { buildChatSystemPrompt, sanitizeConversationMessages } from './prompt.ts';
import { issueChatSessionToken, verifyChatSessionToken } from './session.ts';
import { verifyTurnstileToken } from './turnstile.ts';

const encoder = new TextEncoder();

function sseFrame(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function handleChatRequest({
  request,
  env,
  traceId,
  fetchImpl = fetch
}: {
  request: Request;
  env: PagesEnv;
  traceId: string;
  fetchImpl?: typeof fetch;
}): Promise<Response> {
  if (!isAllowedOriginHeader(request.headers.get('origin'), env) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return errorResponse(403, 'forbidden_origin', 'Origin is not permitted.', traceId);
  }

  if (!capabilities(env).chatEnabled) {
    return errorResponse(
      503,
      'chat_disabled',
      'MobDeals AI assistant is currently disabled. Please use WhatsApp or browse our catalogue.',
      traceId
    );
  }

  const body = await readObject(request, 32768);
  if (!body) return errorResponse(400, 'invalid_request', 'Expected JSON up to 32 KiB.', traceId);

  const locale: 'en' | 'sw' = body.locale === 'sw' ? 'sw' : 'en';
  const currentProductSlug =
    typeof body.currentProductSlug === 'string' && /^[a-z0-9-]+$/i.test(body.currentProductSlug.trim())
      ? body.currentProductSlug.trim().toLowerCase()
      : undefined;

  const sanitized = sanitizeConversationMessages(body.messages);
  if (!sanitized.ok) {
    const status = sanitized.code === 'chat_turn_limit' ? 429 : 422;
    return errorResponse(status, sanitized.code, sanitized.message, traceId);
  }

  const ipPrefix = getClientIpPrefix(request);
  const chatSessionSecret = env.CHAT_SESSION_SECRET!.trim();
  const contactHmacKey = env.CONTACT_HMAC_KEY!.trim();
  const rawSessionHeader = request.headers.get('x-chat-session')?.trim() || (typeof body.sessionToken === 'string' ? body.sessionToken.trim() : '');

  let sessionToken = rawSessionHeader;
  let sessionPayload = rawSessionHeader
    ? await verifyChatSessionToken({
        token: rawSessionHeader,
        chatSessionSecret,
        contactHmacKey,
        ipPrefix
      })
    : null;

  if (!sessionPayload) {
    const requestUrl = new URL(request.url);
    const turnstileResult = await verifyTurnstileToken({
      token: typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined,
      secretKey: env.TURNSTILE_SECRET_KEY!.trim(),
      expectedHostnames: getExpectedTurnstileHostnames(requestUrl.hostname, env),
      expectedAction: 'chat_assistant',
      remoteIp: request.headers.get('cf-connecting-ip'),
      fetchImpl
    });

    if (!turnstileResult.ok) {
      logServerEvent('warn', traceId, 'chat_turnstile_rejected', { reason: turnstileResult.reason ?? 'unknown' });
      return errorResponse(403, 'turnstile_failed', 'Security verification failed. Please retry the check.', traceId);
    }

    const issued = await issueChatSessionToken({
      chatSessionSecret,
      contactHmacKey,
      ipPrefix
    });
    sessionToken = issued.token;
    sessionPayload = issued.payload;
  }

  const reservation = await reserve(env, request, 'chat', sessionPayload.sid, fetchImpl).catch(() => null);
  if (!reservation?.allowed) {
    return errorResponse(reservation ? 429 : 503, 'chat_unavailable',
      'Assistant capacity is limited. Please try later or continue on WhatsApp.', traceId);
  }

  const catalogIndex = await storefrontCatalog(env, fetchImpl).catch(() => null);
  if (!catalogIndex) return errorResponse(503, 'inventory_unavailable', 'Please confirm price and stock on WhatsApp.', traceId);
  const policyIndex = getPolicyIndex();
  const grounding = groundCatalogAndPolicies({
    query: sanitized.lastUserMessage,
    catalogIndex,
    policyIndex,
    currentProductSlug,
    locale
  });
  const systemPrompt = buildChatSystemPrompt({ grounding, policyIndex });

  const matchedProductCards = grounding.matchedProducts.map((product) => ({
    slug: product.slug,
    name: product.name,
    priceKes: product.priceKes,
    conditionLabel: product.conditionLabel,
    warranty: product.warranty,
    inStock: product.inStock
  }));

  const turns = { turnsUsed: reservation.turns, turnsRemaining: 8 - reservation.turns };
  const upstream = new AbortController();
  const cancel = () => upstream.abort();
  if (request.signal.aborted) cancel();
  request.signal.addEventListener('abort', cancel, { once: true });
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(sseFrame('session', { token: sessionToken, ...turns }));
      controller.enqueue(sseFrame('products', { items: matchedProductCards }));
      try {
        const text = await answer(env, systemPrompt, sanitized.messages, reservation.gemini, upstream.signal, fetchImpl);
        if (!upstream.signal.aborted) {
          controller.enqueue(sseFrame('delta', { text }));
          controller.enqueue(sseFrame('done', turns));
        }
      } catch {
        if (!upstream.signal.aborted) {
          logServerEvent('warn', traceId, 'chat_providers_unavailable');
          controller.enqueue(sseFrame('error', {
            code: 'upstream_error', message: 'Please try again later or continue on WhatsApp.'
          }));
        }
      } finally {
        request.signal.removeEventListener('abort', cancel);
        try { controller.close(); } catch { /* Client cancelled. */ }
      }
    },
    cancel
  });

  const headers = baseSecurityHeaders(traceId);
  headers.set('Content-Type', 'text/event-stream; charset=utf-8');
  headers.set('X-Chat-Session', sessionToken);

  return new Response(stream, { status: 200, headers });
}

import { baseSecurityHeaders, errorResponse, logServerEvent } from '../../server/http/response.ts';
import { isAllowedHost, isAllowedOriginHeader } from '../../server/http/security.ts';
import type { PagesContext } from '../../server/http/runtime.ts';

export async function onRequest(context: PagesContext): Promise<Response> {
  const traceId = crypto.randomUUID();
  context.data.traceId = traceId;

  const requestUrl = new URL(context.request.url);
  if (!isAllowedHost(requestUrl.hostname, context.env)) {
    return errorResponse(404, 'not_found', 'Not found', traceId);
  }

  const method = context.request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = context.request.headers.get('origin');
    const secFetchSite = context.request.headers.get('sec-fetch-site');
    if (!isAllowedOriginHeader(origin, context.env) || secFetchSite === 'cross-site') {
      return errorResponse(403, 'forbidden_origin', 'Invalid request origin.', traceId);
    }
  }

  try {
    const response = await context.next();
    const headers = new Headers(response.headers);
    const securityHeaders = baseSecurityHeaders(traceId);
    securityHeaders.forEach((value, key) => {
      if (!headers.has(key)) {
        headers.set(key, value);
      }
    });
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  } catch {
    logServerEvent('error', traceId, 'api_unhandled_error');
    return errorResponse(500, 'internal_error', 'Unexpected server error.', traceId);
  }
}

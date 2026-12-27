const REDACTED_KEY_PATTERN = /(key|secret|token|authorization|password|cookie|pin|hmac|ciphertext)/i;

export function baseSecurityHeaders(traceId: string): Headers {
  const headers = new Headers();
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Trace-Id', traceId);
  return headers;
}

export function jsonResponse(
  body: unknown,
  status: number,
  traceId: string,
  extraHeaders?: HeadersInit
): Response {
  const headers = baseSecurityHeaders(traceId);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  if (extraHeaders) {
    const extras = new Headers(extraHeaders);
    extras.forEach((value, key) => headers.set(key, value));
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  traceId: string,
  extraHeaders?: HeadersInit
): Response {
  return jsonResponse({ error: { code, message, traceId } }, status, traceId, extraHeaders);
}

function redactDetails(details: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) {
    if (REDACTED_KEY_PATTERN.test(key)) {
      safe[key] = '[redacted]';
    } else if (typeof value === 'string' && value.length > 200) {
      safe[key] = `${value.slice(0, 200)}...`;
    } else {
      safe[key] = value;
    }
  }
  return safe;
}

export function logServerEvent(
  level: 'info' | 'warn' | 'error',
  traceId: string,
  event: string,
  details?: Record<string, unknown>
): void {
  const payload = JSON.stringify({
    level,
    traceId,
    event,
    ...(details ? { details: redactDetails(details) } : {})
  });
  if (level === 'error') {
    console.error(payload);
  } else if (level === 'warn') {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}

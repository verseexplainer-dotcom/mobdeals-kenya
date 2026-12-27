export interface TurnstileVerifyResult {
  ok: boolean;
  reason?: string;
  errorCodes?: string[];
}

interface SiteverifyPayload {
  success?: boolean;
  hostname?: string;
  action?: string;
  'error-codes'?: string[];
}

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstileToken({
  token,
  secretKey,
  expectedHostnames,
  expectedAction,
  remoteIp,
  fetchImpl = fetch
}: {
  token: string | undefined;
  secretKey: string;
  expectedHostnames: string[];
  expectedAction?: string;
  remoteIp?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileVerifyResult> {
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken || cleanToken.length > 2048) {
    return { ok: false, reason: 'missing_or_invalid_token' };
  }

  const form = new URLSearchParams();
  form.set('secret', secretKey);
  form.set('response', cleanToken);
  if (remoteIp) {
    form.set('remoteip', remoteIp);
  }

  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString(),
      signal: AbortSignal.timeout(5000)
    });

    if (!response.ok) {
      return { ok: false, reason: `siteverify_http_${response.status}` };
    }

    const data = (await response.json()) as SiteverifyPayload;
    if (data.success !== true) {
      return {
        ok: false,
        reason: 'verification_failed',
        errorCodes: Array.isArray(data['error-codes']) ? data['error-codes'] : []
      };
    }

    const actualHost = typeof data.hostname === 'string' ? data.hostname.toLowerCase() : '';
    const allowedHosts = expectedHostnames.map((host) => host.toLowerCase());
    if (!actualHost || !allowedHosts.includes(actualHost)) {
      return { ok: false, reason: 'hostname_mismatch' };
    }

    if (expectedAction && data.action !== expectedAction) {
      return { ok: false, reason: 'action_mismatch' };
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: 'siteverify_error' };
  }
}

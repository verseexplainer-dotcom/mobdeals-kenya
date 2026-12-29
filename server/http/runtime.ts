export interface PagesEnv {
  SHOP_ORIGIN?: string;
  ALLOW_PREVIEW_ORIGIN?: string;
  ACCOUNTS_ENABLED?: string;
  CHAT_ENABLED?: string;
  CATALOGUE_ENABLED?: string;
  STAFF_ENABLED?: string;
  SALES_ENABLED?: string;
  CONTENT_ENABLED?: string;
  QUOTATIONS_ENABLED?: string;
  INVENTORY_ENABLED?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  PUBLIC_SUPABASE_ANON_KEY?: string;
  CONTACT_HMAC_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  ORDER_EVENT_SECRET?: string;
  GEMINI_API_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  PUBLIC_TURNSTILE_SITE_KEY?: string;
  CHAT_SESSION_SECRET?: string;
  AI?: {
    run(model: string, input: {
      messages: { role: string; content: string }[];
      max_tokens: number;
    }): Promise<{ choices?: { message?: { content?: string } }[] }>;
  };
}

export interface PagesContext {
  request: Request;
  env: PagesEnv;
  next(): Promise<Response>;
  data: Record<string, unknown>;
}

export function capabilities(env: PagesEnv) {
  const ready = Boolean(env.SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim() &&
    (env.CONTACT_HMAC_KEY?.trim().length ?? 0) >= 32);
  const chatEnabled = Boolean(ready && env.CHAT_ENABLED === 'true' && env.GEMINI_API_KEY?.trim() &&
    env.AI?.run && env.TURNSTILE_SECRET_KEY?.trim() && env.PUBLIC_TURNSTILE_SITE_KEY?.trim() &&
    (env.CHAT_SESSION_SECRET?.trim().length ?? 0) >= 32);
  const accountsEnabled = Boolean(ready && env.ACCOUNTS_ENABLED === 'true' &&
    env.PUBLIC_SUPABASE_ANON_KEY?.trim() && env.RESEND_API_KEY?.trim() && env.RESEND_FROM?.trim());
  return { chatEnabled, accountsEnabled, turnstileSiteKey: chatEnabled ? env.PUBLIC_TURNSTILE_SITE_KEY : null };
}

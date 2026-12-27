import type { PagesEnv } from './runtime.ts';

const DEFAULT_SHOP_ORIGIN = 'https://shop.mobdeals.co.ke';
const PREVIEW_HOST_PATTERN = /^[a-z0-9-]+\.mobdeals-kenya\.pages\.dev$/i;
const encoder = new TextEncoder();

export interface AllowedOriginInfo {
  origin: string;
  hostname: string;
  protocol: string;
}

export function getAllowedShopOrigin(env: PagesEnv): AllowedOriginInfo {
  const raw = env.SHOP_ORIGIN?.trim() || DEFAULT_SHOP_ORIGIN;
  const url = new URL(raw);
  return {
    origin: url.origin,
    hostname: url.hostname.toLowerCase(),
    protocol: url.protocol
  };
}

export function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1';
}

export function isAllowedHost(hostname: string, env: PagesEnv): boolean {
  const lower = hostname.toLowerCase();
  const configured = getAllowedShopOrigin(env);
  if (lower === configured.hostname) {
    return true;
  }
  if (env.ALLOW_PREVIEW_ORIGIN === 'true') {
    return PREVIEW_HOST_PATTERN.test(lower) || isLocalHostname(lower);
  }
  return false;
}

export function getExpectedTurnstileHostnames(requestHostname: string, env: PagesEnv): string[] {
  const hosts = new Set<string>([getAllowedShopOrigin(env).hostname]);
  const reqHost = requestHostname.toLowerCase();
  if (isAllowedHost(reqHost, env)) {
    hosts.add(reqHost);
  }
  return Array.from(hosts);
}

export function isAllowedOriginHeader(originHeader: string | null, env: PagesEnv): boolean {
  if (!originHeader) {
    return true;
  }
  try {
    const parsed = new URL(originHeader);
    const hostname = parsed.hostname.toLowerCase();
    if (!isAllowedHost(hostname, env)) {
      return false;
    }
    if (isLocalHostname(hostname)) {
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getClientIpPrefix(request: Request): string {
  const rawHeader =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0] ??
    '';
  const ip = rawHeader.trim();
  if (!ip) return 'unknown';

  const ipv4Match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((part) => Number(part));
    if (octets.every((octet) => octet >= 0 && octet <= 255)) {
      return `${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
    }
  }

  if (ip.includes(':') && /^[0-9a-f:.]+$/i.test(ip)) {
    const normalized = ip.toLowerCase().split(':').slice(0, 4).join(':');
    return `${normalized}::/64`;
  }

  return 'unknown';
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

export async function hmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
  if (!secret) {
    throw new Error('Missing HMAC secret');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return new Uint8Array(sig);
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const bytes = await hmacSha256Bytes(secret, message);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function toBase64Url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    return null;
  }
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

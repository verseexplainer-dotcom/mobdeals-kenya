import {
  constantTimeEqual,
  fromBase64Url,
  hmacSha256Bytes,
  hmacSha256Hex,
  toBase64Url
} from '../http/security.ts';

const SESSION_TTL_SECONDS = 30 * 60;
const decoder = new TextDecoder();

export interface ChatSessionPayload {
  sid: string;
  ipPrefixHmac: string;
  exp: number;
}

export async function issueChatSessionToken({
  chatSessionSecret,
  contactHmacKey,
  ipPrefix,
  sessionId,
  nowMs = Date.now()
}: {
  chatSessionSecret: string;
  contactHmacKey: string;
  ipPrefix: string;
  sessionId?: string;
  nowMs?: number;
}): Promise<{ token: string; payload: ChatSessionPayload }> {
  const sid = sessionId && /^[a-f0-9-]{16,64}$/i.test(sessionId) ? sessionId : crypto.randomUUID();
  const ipPrefixHmac = await hmacSha256Hex(contactHmacKey, `session-ip:${ipPrefix}`);
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload: ChatSessionPayload = { sid, ipPrefixHmac, exp };
  const payloadSegment = toBase64Url(JSON.stringify(payload));
  const sigBytes = await hmacSha256Bytes(chatSessionSecret, `chat-session:${payloadSegment}`);
  const sigSegment = toBase64Url(sigBytes);
  return {
    token: `v1.${payloadSegment}.${sigSegment}`,
    payload
  };
}

export async function verifyChatSessionToken({
  token,
  chatSessionSecret,
  contactHmacKey,
  ipPrefix,
  nowMs = Date.now()
}: {
  token: string;
  chatSessionSecret: string;
  contactHmacKey: string;
  ipPrefix: string;
  nowMs?: number;
}): Promise<ChatSessionPayload | null> {
  if (!token || token.length > 512) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    return null;
  }

  const [, payloadSegment, sigSegment] = parts;
  if (!payloadSegment || !sigSegment) {
    return null;
  }

  const expectedSigBytes = await hmacSha256Bytes(chatSessionSecret, `chat-session:${payloadSegment}`);
  const expectedSig = toBase64Url(expectedSigBytes);
  if (!constantTimeEqual(sigSegment, expectedSig)) {
    return null;
  }

  const decodedBytes = fromBase64Url(payloadSegment);
  if (!decodedBytes) {
    return null;
  }

  try {
    const parsed = JSON.parse(decoder.decode(decodedBytes)) as Partial<ChatSessionPayload>;
    if (
      typeof parsed.sid !== 'string' ||
      !/^[a-f0-9-]{16,64}$/i.test(parsed.sid) ||
      typeof parsed.ipPrefixHmac !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(nowMs / 1000)
    ) {
      return null;
    }

    const expectedIpHmac = await hmacSha256Hex(contactHmacKey, `session-ip:${ipPrefix}`);
    if (!constantTimeEqual(parsed.ipPrefixHmac, expectedIpHmac)) {
      return null;
    }

    return {
      sid: parsed.sid,
      ipPrefixHmac: parsed.ipPrefixHmac,
      exp: parsed.exp
    };
  } catch {
    return null;
  }
}

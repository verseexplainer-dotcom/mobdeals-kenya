import { redactSensitiveText } from '../../src/lib/chat/handoff.ts';
import type { PagesEnv } from '../http/runtime.ts';
import type { ChatTurnMessage } from './prompt.ts';

const maxTokens = 320;
const geminiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent';

type GeminiReply = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
};

// Buffer one bounded answer so a failed primary never leaks a partial answer before fallback.
export async function answer(env: PagesEnv, system: string, history: ChatTurnMessage[],
  useGemini: boolean, signal: AbortSignal, fetchImpl = fetch): Promise<string> {
  const messages = history.slice(-3).map(({ role, content }) => ({ role, content: redactSensitiveText(content) }));
  if (signal.aborted) throw new Error('Disconnected');
  if (useGemini) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 6000);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const response = await fetchImpl(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map(({ role, content }) => ({
            role: role === 'assistant' ? 'model' : 'user', parts: [{ text: content }]
          })),
          generationConfig: { maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: 'minimal' } }
        }),
        signal: controller.signal
      });
      if (response.ok) {
        const payload = await response.json() as GeminiReply;
        const candidate = payload.candidates?.[0];
        if (payload.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(candidate?.finishReason ?? '')) {
          return 'Please ask about MobDeals products, delivery or warranty without sharing personal details.';
        }
        const text = candidate?.content?.parts?.filter(part => !part.thought).map(part => part.text).join('').trim();
        if (text) return text;
      } else {
        await response.body?.cancel();
      }
    } catch {
      // Network, timeout or invalid JSON. Never log provider error bodies or credentials.
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  }

  if (signal.aborted) throw new Error('Disconnected');
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      env.AI!.run('@cf/ibm-granite/granite-4.0-h-micro', {
        messages: [{ role: 'system', content: system }, ...messages],
        max_tokens: maxTokens
      }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('AI timeout')), 8000);
      })
    ]);
    const text = result.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('Empty reply');
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

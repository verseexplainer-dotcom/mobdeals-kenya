// Enforce the limit while reading, including requests without Content-Length.
export async function readObject(request: Request, limit: number) {
  if (!request.headers.get('content-type')?.match(/^application\/json(?:;|$)/i)) return null;
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get('content-length')) > limit) return null;
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const result: unknown = JSON.parse(text + decoder.decode());
    return result && typeof result === 'object' && !Array.isArray(result)
      ? result as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

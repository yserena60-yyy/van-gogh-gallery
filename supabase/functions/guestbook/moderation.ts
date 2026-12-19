const moderationEndpoint = 'https://api.openai.com/v1/moderations';

function needsManualReview(text: string) {
  const normalized = text.normalize('NFKC');
  return /(?:https?:\/\/|www\.|[\w-]+\.(?:com|net|org|cn|io|co|xyz)\b)/i.test(normalized)
    || /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/u.test(normalized)
    || /\+?\d(?:[\s().-]*\d){7,}/.test(normalized);
}

export async function canPublishReflection(nickname: string, body: string, key: string | undefined) {
  if (!key || needsManualReview(nickname) || needsManualReview(body)) return false;
  try {
    const response = await fetch(moderationEndpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'omni-moderation-latest',
        input: nickname ? `${nickname}\n${body}` : body,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return false;
    const { results } = await response.json();
    return Array.isArray(results) && results.length === 1 && results[0]?.flagged === false;
  } catch {
    return false;
  }
}

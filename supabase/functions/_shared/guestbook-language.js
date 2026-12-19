/**
 * @param {string} text
 * @param {(text: string) => { lang: string, accuracy: number }[]} detectAll
 */
export function detectGuestbookLanguage(text, detectAll) {
  const [best, next] = detectAll(text);
  if (!best || !['en', 'zh'].includes(best.lang)) return 'und';
  // Leave ambiguous text untranslated (for example a name or an emoji).
  if (next && best.accuracy < next.accuracy * 1.35) return 'und';
  return best.lang;
}

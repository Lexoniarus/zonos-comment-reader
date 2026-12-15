export function spokenText(text: string): string {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+/giu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** Keep comments verbatim apart from whitespace and URLs; split at sentence/word boundaries. */
export function splitText(text: string, limit = 400): string[] {
  const clean = spokenText(text);
  if (!clean) return [];
  const sentences = Array.from(
    new Intl.Segmenter('de', { granularity: 'sentence' }).segment(clean),
    (s) => s.segment.trim(),
  );
  const chunks: string[] = [];
  let chunk = '';
  for (const sentence of sentences) {
    for (const word of sentence.split(/\s+/u)) {
      if (chunk && chunk.length + word.length + 1 > limit) {
        chunks.push(chunk);
        chunk = '';
      }
      // Pathological unbroken strings must not overflow the model's prompt budget.
      if (word.length > limit) {
        if (chunk) {
          chunks.push(chunk);
          chunk = '';
        }
        const chars = Array.from(word);
        while (chars.length > limit) chunks.push(chars.splice(0, limit).join(''));
        chunk = chars.join('');
      } else chunk += `${chunk ? ' ' : ''}${word}`;
    }
    if (chunk) {
      chunks.push(chunk);
      chunk = '';
    }
  }
  return chunks;
}

/**
 * Text side of KorvaTTS (port of korvatts/text_processor.py, Apache-2.0).
 * The model reads raw Unicode code points mapped through unicode_indexer.json, built on NFKD-decomposed text,
 * so Vietnamese diacritics become base letter + combining marks before the lookup. Do not change the
 * normalisation form without retraining the text encoder.
 */

export const KORVA_LANG = 'vi';

const EMOJI_RE =
  /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}☀-⛿✀-➿\u{1F1E6}-\u{1F1FF}]+/gu;

const CHAR_REPLACEMENTS: Array<[string, string]> = [
  ['–', '-'], ['‑', '-'], ['—', '-'], ['_', ' '],
  ['“', '"'], ['”', '"'], ['‘', "'"], ['’', "'"], ['´', "'"], ['`', "'"],
  ['[', ' '], [']', ' '], ['|', ' '], ['/', ' '], ['#', ' '], ['→', ' '], ['←', ' '],
];

const EXPR_REPLACEMENTS: Array<[string, string]> = [['@', ' at '], ['e.g.,', 'for example, '], ['i.e.,', 'that is, ']];

const TRAILING_PUNCT_RE = /[.!?;:,'")\]}…。」』】〉》›»]$/;

// Sentence boundary: punctuation + whitespace, excluding common abbreviations / initials
const SENTENCE_SPLIT_RE =
  /(?<!Mr\.)(?<!Mrs\.)(?<!Ms\.)(?<!Dr\.)(?<!Prof\.)(?<!Sr\.)(?<!Jr\.)(?<!Ph\.D\.)(?<!etc\.)(?<!e\.g\.)(?<!i\.e\.)(?<!vs\.)(?<!Inc\.)(?<!Ltd\.)(?<!Co\.)(?<!Corp\.)(?<!St\.)(?<!Ave\.)(?<!Blvd\.)(?<!\b[A-Z]\.)(?<=[.!?])\s+/;

/** Clean raw text and wrap it in the language tags the text encoder expects. */
export const normalizeText = (input: string, lang: string = KORVA_LANG): string => {
  let text = input.normalize('NFKD');
  text = text.replace(EMOJI_RE, '');
  for (const [from, to] of CHAR_REPLACEMENTS) text = text.split(from).join(to);
  text = text.replace(/[♥☆♡©\\]/g, '');
  for (const [from, to] of EXPR_REPLACEMENTS) text = text.split(from).join(to);

  // Tighten spacing before punctuation and collapse repeated quotes
  text = text.replace(/ ([,.!?;:'])/g, '$1');
  for (const dup of ['""', "''", '``']) {
    while (text.includes(dup)) text = text.split(dup).join(dup[0]);
  }
  text = text.replace(/\s+/g, ' ').trim();

  if (text && !TRAILING_PUNCT_RE.test(text)) text += '.';
  return `<${lang}>${text}</${lang}>`;
};

const splitLongSentence = (sentence: string, maxLen: number): string[] => {
  if (sentence.length <= maxLen) return [sentence];
  const pieces: string[] = [];
  let current = '';
  for (const word of sentence.split(/\s+/).filter(Boolean)) {
    if (current && current.length + word.length + 1 > maxLen) {
      pieces.push(current);
      current = word;
    } else {
      current += (current ? ' ' : '') + word;
    }
  }
  if (current) pieces.push(current);
  // A single "word" longer than maxLen (e.g. a URL) is hard-cut
  const out: string[] = [];
  for (const piece of pieces) for (let i = 0; i < piece.length; i += maxLen) out.push(piece.slice(i, i + maxLen));
  return out;
};

/** Split long text into sentence-aligned chunks no longer than maxLen characters. */
export const chunkText = (text: string, maxLen = 300): string[] => {
  const paragraphs = text
    .trim()
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  for (const paragraph of paragraphs) {
    let current = '';
    for (const sentence of paragraph.split(SENTENCE_SPLIT_RE)) {
      for (const piece of splitLongSentence(sentence, maxLen)) {
        if (current.length + piece.length + 1 <= maxLen) {
          current += (current ? ' ' : '') + piece;
        } else {
          if (current) chunks.push(current.trim());
          current = piece;
        }
      }
    }
    if (current) chunks.push(current.trim());
  }
  return chunks;
};

/**
 * Map characters to ids, silently dropping any the vocabulary does not cover. The table marks unknown code
 * points with -1 and only spans the BMP (65536 entries); feeding -1 to the ONNX embedding gather would wrap
 * to the last vocabulary row.
 */
export const textToIds = (normalized: string, indexer: ArrayLike<number>): number[] => {
  const ids: number[] = [];
  for (const ch of normalized) {
    const code = ch.codePointAt(0)!;
    if (code < indexer.length && indexer[code] >= 0) ids.push(indexer[code]);
  }
  return ids;
};

/** Normalise + map one chunk of text to the model's character ids. */
export const encodeText = (text: string, indexer: ArrayLike<number>, lang: string = KORVA_LANG): number[] =>
  textToIds(normalizeText(text, lang), indexer);

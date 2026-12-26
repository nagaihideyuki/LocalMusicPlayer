const ASCII = /^[\x20-\x7e]*$/;
const COMBINING_MARKS = /[\u0300-\u036f]/g;
const LEADING_PUNCTUATION = /^[\s!-/:-@[-`{-~\u00a1\u00ab\u00bb\u00bf\u2018-\u201f\u2026]+/;
const LEADING_ARTICLE = /^(?:the|an|a) (?=\S)/;

/** Folds case, accents and width, so that "Beyoncé", "BEYONCE" and "Ｂｅｙｏｎｃｅ" are equal. */
export function fold(text: string): string {
  const plain = ASCII.test(text) ? text : text.normalize('NFKD').replace(COMBINING_MARKS, '');
  return plain.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Key for alphabetical order: ignores leading punctuation and articles, sorts numbers by value. */
export function sortKey(text: string | null): string {
  if (!text) return '';
  const folded = fold(text);
  const bare = folded.replace(LEADING_PUNCTUATION, '').replace(LEADING_ARTICLE, '') || folded;
  return bare.replace(/\d+/g, (digits) => digits.padStart(8, '0'));
}

export function searchTerms(query: string): string[] {
  return fold(query).split(' ').filter(Boolean);
}

/** Text of a file that does not say how it is written: UTF-16, UTF-8 or, if it is neither, Windows Latin. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Repairs text from a tag that claims to be Latin-1 but holds UTF-8, as many programs write it. */
export function repairLatin(text: string): string {
  const isSuspect = /[\x80-\xff]/.test(text) && !/[^\0-\xff]/.test(text);
  return isSuspect ? decodeText(Uint8Array.from(text, (character) => character.charCodeAt(0))) : text;
}

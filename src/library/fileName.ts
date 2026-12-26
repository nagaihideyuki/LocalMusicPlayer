const EXTENSION = /\.([a-z0-9]{1,5})$/i;
const SEPARATOR = /\s+[-\u2013\u2014]\s+/;

/**
 * A leading track number, such as `01 `, `01. `, `1) `, `12 - ` or `1-01 ` (disc and track).
 *
 * A bare number counts only when it is zero-padded, so that "99 Problems" and "7 rings" survive.
 */
const TRACK_NUMBER = /^(?:\d-)?(?:0\d(?:\s*[.)-]\s*|\s+)|\d{1,3}(?:\s*[.)]\s*(?=\D)|\s+-\s+))(?=\S)/;

export function extensionOf(fileName: string): string {
  return EXTENSION.exec(fileName)?.[1]?.toLowerCase() ?? '';
}

/** Title and artist as far as a file name such as `01 - Artist - Title.mp3` gives them away. */
export function guessFromFileName(fileName: string): { title: string; artist: string | null } {
  const name = fileName.replace(EXTENSION, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = name.replace(TRACK_NUMBER, '').split(SEPARATOR).filter(Boolean);
  if (parts.length < 2) return { title: parts[0] ?? (name || fileName), artist: null };

  // `Artist - Album - 05 - Title`
  const number = parts.findIndex((part, i) => i > 0 && i < parts.length - 1 && /^\d+$/.test(part));
  const titleParts = parts.slice(number === -1 ? 1 : number + 1);
  return { artist: parts[0]!, title: titleParts.join(' - ') };
}

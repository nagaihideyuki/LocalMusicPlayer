export type LyricLine = {
  /** Seconds from the start of the song. */
  time: number;
  /** Has several rows when a translation or a second voice comes at the same time. */
  text: string;
};

export type Lyrics = { kind: 'synced'; lines: LyricLine[] } | { kind: 'plain'; lines: string[] };

const TIME = String.raw`(\d{1,3}):(\d{1,2})(?:[.:,](\d{1,3}))?`;
/** `[01:02.34]` in front of a line, or several of them when the line is sung more than once. */
const LINE_TIMES = new RegExp(String.raw`^\s*(?:\[${TIME}\]\s*)+`);
/** Some files also have a time in front of each word, mostly as `<01:02.34>`. */
const ANY_TIME = new RegExp(String.raw`\[${TIME}\]|<${TIME}>`, 'g');
/** `[ar:The Testers]` and the like. Other words in brackets, such as `[Chorus]`, belong to the text. */
const INFO = /^\s*\[(?:al|ar|au|by|id|la|length|lr|offset|re|ti|tool|ve|#)\s*:.*\]\s*$/i;
const OFFSET = /^\s*\[offset\s*:\s*([+-]?\d+)\s*\]/im;

/** Lines this close together are one line and its translation. */
const SAME_TIME = 0.1;
/** An empty line shows as a note when the singer rests for at least this long. */
const PAUSE = 4;
const NOTE = '♪';

/** Reads LRC text. Text without times comes back as plain lyrics, and null means that nothing is left. */
export function parseLyrics(source: string): Lyrics | null {
  // A positive offset means that the lyrics come sooner.
  const offset = Number(OFFSET.exec(source)?.[1] ?? 0) / 1000;
  const timed: LyricLine[] = [];
  const plain: string[] = [];
  let latest: LyricLine[] = [];

  for (const row of source.replace(/[\0\ufeff]/g, '').split(/\r\n?|\n/)) {
    if (INFO.test(row)) continue;
    const times = LINE_TIMES.exec(row)?.[0] ?? '';
    const text = row.slice(times.length).replace(ANY_TIME, '').replace(/ {2,}/g, ' ').trim();
    plain.push(text);
    if (times) {
      latest = [...times.matchAll(ANY_TIME)].map(([, minutes, seconds, fraction = '0']) => ({
        time: Math.max(0, Number(minutes) * 60 + Number(`${seconds}.${fraction}`) - offset),
        text,
      }));
      timed.push(...latest);
    } else if (text) {
      // A row without a time goes on with the line above it.
      for (const line of latest) line.text = joined(line.text, text);
    }
  }

  const lines = arrange(timed);
  // A single time tells nothing about the other rows.
  if (lines.filter((line) => line.text !== NOTE).length > 1) return { kind: 'synced', lines };
  const tidy = plain.filter((text, i) => text || plain[i - 1]);
  while (tidy.length > 0 && !tidy.at(-1)) tidy.pop();
  return tidy.length > 0 ? { kind: 'plain', lines: tidy } : null;
}

const joined = (above: string, below: string) => (above && below ? `${above}\n${below}` : above || below);

/** Puts lines in the order of their times. Empty ones become a note or go. */
function arrange(timed: readonly LyricLine[]): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const { time, text } of [...timed].sort((a, b) => a.time - b.time)) {
    const last = lines.at(-1);
    if (last && time - last.time < SAME_TIME) last.text = joined(last.text, text);
    // One empty line is enough to say that nobody sings.
    else if (text || !last || last.text) lines.push({ time, text });
  }
  return lines.flatMap((line, i) => {
    if (line.text) return [line];
    const rest = (lines[i + 1]?.time ?? Infinity) - line.time;
    return rest >= PAUSE ? [{ ...line, text: NOTE }] : [];
  });
}

/** The line that is sung at `position`, or -1 before the first one. */
export function findLine(lines: readonly LyricLine[], position: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (lines[middle]!.time <= position) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

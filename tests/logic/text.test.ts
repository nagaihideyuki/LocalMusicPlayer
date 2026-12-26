import { describeError, formatAgo, formatTime, formatTotal, plural } from '@/utils/format';
import { fold, searchTerms, sortKey } from '@/utils/text';

describe('search text', () => {
  test('ignores case, accents and character width', () => {
    expect(fold('  BEYONCÉ  Knowles ')).toBe('beyonce knowles');
    expect(fold('Ｂｅｙｏｎｃｅ')).toBe('beyonce');
    expect(fold('Sigur Rós')).toBe('sigur ros');
  });

  test('keeps other scripts searchable', () => {
    expect(fold('夜の散歩')).toContain(fold('散歩'));
    expect(fold('ガラス')).toBe(fold('ｶﾞﾗｽ'));
  });

  test('splits a query into terms', () => {
    expect(searchTerms('  Blue   HOUR ')).toEqual(['blue', 'hour']);
    expect(searchTerms('   ')).toEqual([]);
  });
});

describe('alphabetical order', () => {
  const sorted = (titles: string[]) =>
    [...titles].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));

  test('skips articles and leading punctuation', () => {
    expect(sorted(['The Zoo', '"Heroes"', 'A Love Supreme', '(Sittin’ On) The Dock'])).toEqual([
      '"Heroes"',
      'A Love Supreme',
      '(Sittin’ On) The Dock',
      'The Zoo',
    ]);
  });

  test('sorts numbers by value', () => {
    expect(sorted(['Track 10', 'Track 2', 'Track 1'])).toEqual(['Track 1', 'Track 2', 'Track 10']);
  });

  test('keeps titles that are nothing but an article or punctuation', () => {
    expect(sortKey('The')).toBe('the');
    expect(sortKey('!!!')).toBe('!!!');
    expect(sortKey(null)).toBe('');
  });
});

describe('labels', () => {
  test('playing time', () => {
    expect([0, 7.9, 187, 3600, 3765].map(formatTime)).toEqual(['0:00', '0:07', '3:07', '1:00:00', '1:02:45']);
    expect([null, NaN, -1].map(formatTime)).toEqual(['-:--', '-:--', '-:--']);
  });

  test('total length', () => {
    expect([28.4, 59.7, 90, 2880, 3600, 11520].map(formatTotal)).toEqual([
      ...['28 sec', '1 min', '2 min', '48 min', '1 hr', '3 hr 12 min'],
    ]);
  });

  test('how long ago', () => {
    const now = new Date(2026, 2, 5, 18, 0).getTime();
    const ago = (minutes: number) => formatAgo(now - minutes * 60_000, now);
    expect([0.5, 5, 59, 60, 23 * 60 + 59].map(ago)).toEqual([
      ...['just now', '5 min ago', '59 min ago', '1 hr ago', '23 hr ago'],
    ]);
    expect(ago(2 * 24 * 60)).toBe('Mar 3, 2026');
  });

  test('errors name their cause, and a full storage in plain words', () => {
    const wrapped = (cause: string) => new Error(`Calling the 'runSync' function has failed\n→ Caused by: ${cause}`);
    expect(describeError(wrapped('Error code 11: database disk image is malformed'))).toBe(
      'Error code 11: database disk image is malformed'
    );
    for (const error of [
      wrapped('Error code 13: database or disk is full'),
      new Error('write failed: ENOSPC (No space left on device)'),
    ]) {
      expect(describeError(error)).toBe('There is no storage left on this device.');
    }
    expect(describeError('odd')).toBe('odd');
  });

  test('counts', () => {
    expect(plural(1, 'song')).toBe('1 song');
    expect(plural(12345, 'song')).toBe('12,345 songs');
  });
});

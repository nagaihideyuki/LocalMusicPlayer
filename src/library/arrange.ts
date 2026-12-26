import type { Track } from '@/db/tracks';
import { sortKey } from '@/utils/text';

export type SortKey = 'title' | 'artist' | 'added' | 'duration' | 'custom';
export type SortOrder = { by: SortKey; descending: boolean };

export type FilterKind = 'artist' | 'album' | 'folder';
export type LibraryFilter = { kind: 'liked' } | { kind: FilterKind; value: string };

export const DEFAULT_SORT: SortOrder = { by: 'title', descending: false };

/** Whether "All songs" lists it: not hidden or removed, not a second copy, and the file is there. */
export function isInLibrary(track: Track): boolean {
  return track.status === 'active' && track.duplicateOf === null && track.uri !== null;
}

type Compare = (a: Track, b: Track) => number;

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const COMPARE: Record<SortKey, Compare> = {
  title: (a, b) => text(a.sortTitle, b.sortTitle) || text(a.sortArtist, b.sortArtist),
  artist: (a, b) => text(a.sortArtist, b.sortArtist),
  added: (a, b) => a.addedAt - b.addedAt,
  duration: (a, b) => a.duration! - b.duration!,
  custom: (a, b) => a.position - b.position,
};

/** Songs without a value come last in either direction, where they are out of the way. */
const lacksValue: Partial<Record<SortKey, (track: Track) => boolean>> = {
  artist: (track) => track.artist === null,
  duration: (track) => track.duration === null,
};

/** Order among equals, which stays the same in either direction. */
const withinArtist: Compare = (a, b) => text(a.album ?? '', b.album ?? '') || COMPARE.title(a, b);

export function sortTracks(tracks: readonly Track[], { by, descending }: SortOrder): Track[] {
  const compare = COMPARE[by];
  const direction = descending ? -1 : 1;
  const isLast = lacksValue[by] ?? (() => false);
  const tieBreak = by === 'artist' ? withinArtist : COMPARE.title;
  return [...tracks].sort(
    (a, b) =>
      Number(isLast(a)) - Number(isLast(b)) ||
      (isLast(a) ? 0 : compare(a, b) * direction) ||
      tieBreak(a, b) ||
      a.id - b.id
  );
}

/** Folds of the search text are stored with each song, so this is only a handful of comparisons. */
export function matches(track: Track, terms: readonly string[]): boolean {
  return terms.every((term) => track.searchText.includes(term));
}

export function filterTracks(
  tracks: readonly Track[],
  filter: LibraryFilter | null,
  terms: readonly string[],
  liked: ReadonlySet<number>
): readonly Track[] {
  if (!filter && terms.length === 0) return tracks;
  return tracks.filter((track) => {
    if (filter?.kind === 'liked') {
      if (!liked.has(track.id)) return false;
    } else if (filter && track[filter.kind] !== filter.value) {
      return false;
    }
    return matches(track, terms);
  });
}

/** All artists, albums or folders with the number of their songs, in alphabetical order. */
export function groupTracks(
  tracks: readonly Track[],
  kind: FilterKind
): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const track of tracks) {
    const value = track[kind];
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts]
    .map(([value, count]) => ({ value, count, key: sortKey(value) }))
    .sort((a, b) => text(a.key, b.key))
    .map(({ value, count }) => ({ value, count }));
}

const RECENT = 100;

/** The songs played last, latest first. */
export function recentlyPlayed(tracks: Iterable<Track>): Track[] {
  return [...tracks]
    .filter((track) => track.lastPlayedAt !== null && track.status !== 'removed' && track.uri !== null)
    .sort((a, b) => b.lastPlayedAt! - a.lastPlayedAt!)
    .slice(0, RECENT);
}

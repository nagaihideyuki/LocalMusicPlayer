import { create } from 'zustand';

import type { Playlist } from '@/db/playlists';
import type { Source } from '@/db/sources';
import type { Track } from '@/db/tracks';
import { DEFAULT_SORT, type SortOrder } from '@/library/arrange';
import type { ImportProgress, ImportSummary } from '@/library/importer';

export type LibraryState = {
  /** Every song the app knows, including hidden, removed, duplicate and missing ones. */
  tracks: ReadonlyMap<number, Track>;
  /** "Liked Songs" first, then the user's own, latest first. */
  playlists: readonly Playlist[];
  liked: ReadonlySet<number>;
  sources: readonly Source[];
  sort: SortOrder;
  /** What the running import is doing, or null when none is running. */
  progress: ImportProgress | null;
  lastImport: ImportSummary | null;
};

export const EMPTY_LIBRARY: LibraryState = {
  tracks: new Map(),
  playlists: [],
  liked: new Set(),
  sources: [],
  sort: DEFAULT_SORT,
  progress: null,
  lastImport: null,
};

/** The library as the interface shows it. Only the `LibraryController` writes to it. */
export const useLibrary = create<LibraryState>(() => EMPTY_LIBRARY);

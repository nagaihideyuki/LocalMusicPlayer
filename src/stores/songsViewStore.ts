import { create } from 'zustand';

import type { LibraryFilter } from '@/library/arrange';

/** What the "Songs" tab is narrowed down to. Menus elsewhere set it, for example "Go to artist". */
export const useSongsView = create<{ query: string; filter: LibraryFilter | null }>(() => ({
  query: '',
  filter: null,
}));

export const setQuery = (query: string) => useSongsView.setState({ query });
export const setFilter = (filter: LibraryFilter | null) => useSongsView.setState({ filter });

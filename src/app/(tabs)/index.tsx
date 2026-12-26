import type { FlashListRef } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import * as actions from '@/actions';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import type { IconName } from '@/components/Icon';
import { ImportStatus } from '@/components/ImportStatus';
import { List } from '@/components/List';
import { ListHeader } from '@/components/ListHeader';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SearchField } from '@/components/SearchField';
import { SelectionActions, SelectionHeader } from '@/components/SelectionBar';
import { Sheet, SheetRow, SheetTitle } from '@/components/Sheet';
import { useSongSheets } from '@/components/SongSheets';
import { TrackRow } from '@/components/TrackRow';
import type { Track } from '@/db/tracks';
import { useSelection } from '@/hooks/useSelection';
import {
  filterTracks,
  isInLibrary,
  sortTracks,
  type FilterKind,
  type LibraryFilter,
  type SortKey,
} from '@/library/arrange';
import { library, player } from '@/services';
import { useLibrary } from '@/stores/libraryStore';
import { setFilter, setQuery, useSongsView } from '@/stores/songsViewStore';
import { searchTerms } from '@/utils/text';

const SORTS: { by: SortKey; label: string; icon: IconName; up: string; down: string }[] = [
  { by: 'title', label: 'Title', icon: 'sort-by-alpha', up: 'A to Z', down: 'Z to A' },
  { by: 'artist', label: 'Artist', icon: 'person', up: 'A to Z', down: 'Z to A' },
  { by: 'added', label: 'Date added', icon: 'history', up: 'Oldest first', down: 'Newest first' },
  { by: 'duration', label: 'Duration', icon: 'schedule', up: 'Shortest first', down: 'Longest first' },
  { by: 'custom', label: 'My order', icon: 'drag-handle', up: '', down: '' },
];

const FILTERS: { kind: FilterKind; label: string; icon: IconName }[] = [
  { kind: 'artist', label: 'Artist', icon: 'person' },
  { kind: 'album', label: 'Album', icon: 'album' },
  { kind: 'folder', label: 'Folder', icon: 'folder' },
];

function contextTitle(filter: LibraryFilter | null, query: string): string {
  if (query.trim()) return `Search “${query.trim()}”`;
  if (!filter) return 'All songs';
  return filter.kind === 'liked' ? 'Liked songs' : filter.value;
}

export default function SongsScreen() {
  const router = useRouter();
  const tracks = useLibrary((state) => state.tracks);
  const liked = useLibrary((state) => state.liked);
  const sort = useLibrary((state) => state.sort);
  const isImporting = useLibrary((state) => state.progress !== null);
  const { query, filter } = useSongsView();
  const [isSortOpen, setIsSortOpen] = useState(false);
  const selection = useSelection();
  const { sheets, openMenu, addToPlaylist } = useSongSheets();
  const list = useRef<FlashListRef<Track>>(null);

  // Typing stays smooth in a library of thousands, because the list may lag a little behind.
  const terms = useDeferredValue(query);
  const sorted = useMemo(
    () => sortTracks([...tracks.values()].filter(isInLibrary), sort),
    [tracks, sort]
  );
  const shown = useMemo(
    () => filterTracks(sorted, filter, searchTerms(terms), liked),
    [sorted, filter, terms, liked]
  );

  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [sort, filter, terms]);

  const ids = () => shown.map((track) => track.id);
  const context = { kind: 'library' as const, title: contextTitle(filter, terms) };
  const onPress = (track: Track) => {
    if (selection.isActive) selection.toggle(track.id);
    else player.playList(ids(), context, { startIndex: shown.indexOf(track) });
  };

  const current = SORTS.find(({ by }) => by === sort.by)!;
  const direction = sort.descending ? current.down : current.up;

  return (
    <View style={styles.screen}>
      {selection.isActive ? (
        <SelectionHeader selection={selection} all={ids()} />
      ) : (
        <ScreenHeader title="Songs" back="none" />
      )}
      <SearchField value={query} onChange={setQuery} placeholder="Search songs, artists, albums" />
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chips}>
          <Chip
            icon="swap-vert"
            label={current.label}
            description={`Sorted by ${current.label}${direction && `, ${direction}`}. Change`}
            onPress={() => setIsSortOpen(true)}
          />
          <Chip
            icon="favorite"
            label="Liked"
            selected={filter?.kind === 'liked'}
            onPress={() => setFilter(filter?.kind === 'liked' ? null : { kind: 'liked' })}
          />
          {FILTERS.map(({ kind, label, icon }) =>
            filter?.kind === kind ? (
              <Chip
                key={kind}
                selected
                icon="close"
                label={filter.value}
                description={`${label}: ${filter.value}. Show all`}
                onPress={() => setFilter(null)}
              />
            ) : (
              <Chip
                key={kind}
                icon={icon}
                label={label}
                description={`Filter by ${label.toLowerCase()}`}
                onPress={() => router.push(`/filter/${kind}`)}
              />
            )
          )}
        </ScrollView>
      </View>
      <ImportStatus />

      <List
        ref={list}
        data={shown}
        keyExtractor={(track) => String(track.id)}
        extraData={selection.ids}
        renderItem={({ item }) => (
          <TrackRow
            track={item}
            selected={selection.isActive ? selection.ids.has(item.id) : undefined}
            onPress={onPress}
            onLongPress={(track) => selection.toggle(track.id)}
            onMenu={openMenu}
          />
        )}
        ListHeaderComponent={
          shown.length > 0 ? (
            <ListHeader
              tracks={shown}
              onPlay={() => player.playList(ids(), context, { shuffle: false })}
              onShuffle={() => player.playList(ids(), context, { shuffle: true })}
            />
          ) : null
        }
        ListEmptyComponent={
          sorted.length > 0 ? (
            <EmptyState
              icon="search-off"
              title="Nothing found"
              message="No song matches the search and filters."
              action={{
                label: 'Show all songs',
                onPress: () => {
                  setQuery('');
                  setFilter(null);
                }
              }}
            />
          ) : isImporting ? null : (
            <EmptyState
              icon="library-music"
              title="No songs yet"
              message="Choose the folders on this device that hold your music."
              action={{ label: 'Add music', onPress: () => router.navigate('/import') }}
            />
          )
        }
        refreshing={false}
        onRefresh={sorted.length > 0 ? actions.rescan : undefined}
      />

      {selection.isActive && (
        <SelectionActions
          selection={selection}
          actions={[
            { icon: 'playlist-play', label: 'Play next', run: actions.playNext },
            { icon: 'queue-music', label: 'Queue', run: actions.addToQueue },
            { icon: 'playlist-add', label: 'Playlist', run: addToPlaylist },
            { icon: 'visibility-off', label: 'Hide', run: actions.hide },
            { icon: 'remove-circle-outline', label: 'Remove', run: actions.removeFromLibrary },
          ]}
        />
      )}

      <Sheet
        isOpen={isSortOpen}
        onClose={() => setIsSortOpen(false)}
        header={<SheetTitle title="Sort by" />}>
        {SORTS.map(({ by, label, icon, up, down }) => {
          const isCurrent = by === sort.by;
          // Choosing the same order again turns it round. Dates start with the newest.
          const descending = isCurrent && up ? !sort.descending : by === 'added';
          return (
            <SheetRow
              key={by}
              icon={icon}
              label={label}
              detail={isCurrent ? direction : undefined}
              selected={isCurrent}
              onPress={() => library.setSort({ by, descending })}
            />
          );
        })}
        <SheetRow
          icon="swap-vert"
          label="Arrange songs by hand"
          onPress={() => router.push('/arrange')}
        />
      </Sheet>
      {sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
});

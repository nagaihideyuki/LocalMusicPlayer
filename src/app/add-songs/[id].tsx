import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as actions from '@/actions';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { List } from '@/components/List';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SearchField } from '@/components/SearchField';
import { TrackRow } from '@/components/TrackRow';
import type { Track } from '@/db/tracks';
import { useSelection } from '@/hooks/useSelection';
import { DEFAULT_SORT, filterTracks, isInLibrary, sortTracks } from '@/library/arrange';
import { useLibrary } from '@/stores/libraryStore';
import { plural } from '@/utils/format';
import { searchTerms } from '@/utils/text';

const NONE: ReadonlySet<number> = new Set();

/** Ticks songs of the library to put into a playlist. */
export default function AddSongsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { bottom } = useSafeAreaInsets();
  const playlist = useLibrary((state) => state.playlists.find((list) => String(list.id) === id));
  const tracks = useLibrary((state) => state.tracks);
  const [query, setQuery] = useState('');
  const terms = useDeferredValue(query);
  const { ids, toggle } = useSelection();

  const available = useMemo(() => {
    const present = new Set(playlist?.trackIds);
    const missing = [...tracks.values()].filter((track) => isInLibrary(track) && !present.has(track.id));
    return sortTracks(missing, DEFAULT_SORT);
  }, [tracks, playlist]);
  const shown = useMemo(
    () => filterTracks(available, null, searchTerms(terms), NONE),
    [available, terms]
  );

  return (
    <View style={styles.screen}>
      <ScreenHeader title={`Add to ${playlist?.name ?? 'playlist'}`} back="close" />
      <SearchField value={query} onChange={setQuery} placeholder="Search songs, artists, albums" />
      <List
        data={shown}
        keyExtractor={(track) => String(track.id)}
        extraData={ids}
        renderItem={({ item }) => (
          <TrackRow
            track={item}
            selected={ids.has(item.id)}
            onPress={(track: Track) => toggle(track.id)}
          />
        )}
        ListEmptyComponent={
          <EmptyState
            icon="library-music"
            title="Nothing to add"
            message={available.length > 0 ? 'No song matches the search.' : 'All your songs are already in here.'}
          />
        }
        contentContainerStyle={styles.list}
      />
      <View style={[styles.footer, { paddingBottom: bottom + 12 }]}>
        <Button
          label={ids.size > 0 ? `Add ${plural(ids.size, 'song')}` : 'Tap songs to select them'}
          disabled={ids.size === 0 || !playlist}
          onPress={() => {
            router.back();
            if (playlist) actions.addToPlaylist(playlist, [...ids]);
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingVertical: 8 },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
});

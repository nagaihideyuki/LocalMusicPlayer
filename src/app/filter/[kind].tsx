import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { List } from '@/components/List';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SearchField } from '@/components/SearchField';
import { Text } from '@/components/Text';
import { groupTracks, isInLibrary, type FilterKind } from '@/library/arrange';
import { useLibrary } from '@/stores/libraryStore';
import { setFilter } from '@/stores/songsViewStore';
import { colors, TOUCH } from '@/theme/theme';
import { plural } from '@/utils/format';
import { fold } from '@/utils/text';

const NAMES: Record<FilterKind, { title: string; search: string }> = {
  artist: { title: 'Artists', search: 'Search artists' },
  album: { title: 'Albums', search: 'Search albums' },
  folder: { title: 'Folders', search: 'Search folders' },
};

/** Picks the artist, album or folder that the "Songs" tab is narrowed down to. */
export default function FilterScreen() {
  const router = useRouter();
  const { kind } = useLocalSearchParams<{ kind: FilterKind }>();
  const { bottom } = useSafeAreaInsets();
  const tracks = useLibrary((state) => state.tracks);
  const [query, setQuery] = useState('');

  const groups = useMemo(
    () => groupTracks([...tracks.values()].filter(isInLibrary), kind),
    [tracks, kind]
  );
  const shown = groups.filter(({ value }) => fold(value).includes(fold(query)));

  return (
    <View style={styles.screen}>
      <ScreenHeader title={NAMES[kind].title} />
      <SearchField value={query} onChange={setQuery} placeholder={NAMES[kind].search} />
      <List
        data={shown}
        keyExtractor={({ value }) => value}
        renderItem={({ item: { value, count } }) => (
          <Pressable
            accessibilityRole="button"
            android_ripple={{ color: colors.ripple }}
            onPress={() => {
              setFilter({ kind, value });
              router.back();
            }}
            style={styles.row}>
            <Text numberOfLines={1} style={styles.name}>
              {value}
            </Text>
            <Text variant="small" tone="muted">
              {plural(count, 'song')}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="search-off"
            title="Nothing here"
            message={groups.length > 0 ? 'No name matches the search.' : 'Your songs do not carry this information.'}
          />
        }
        contentContainerStyle={{ paddingTop: 8, paddingBottom: bottom + 16 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  row: { minHeight: TOUCH + 4, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20 },
  name: { flex: 1 },
});

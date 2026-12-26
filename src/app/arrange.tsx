import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { ReorderableSongs } from '@/components/ReorderableSongs';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Text } from '@/components/Text';
import { isInLibrary, sortTracks } from '@/library/arrange';
import { library } from '@/services';
import { useLibrary } from '@/stores/libraryStore';
import { moved } from '@/utils/list';

/** Puts the library into an order of its own, beginning with the one that is on screen now. */
export default function ArrangeScreen() {
  const tracks = useLibrary((state) => state.tracks);
  const [order, setOrder] = useState(() => {
    const { sort } = useLibrary.getState();
    const listed = sortTracks([...tracks.values()].filter(isInLibrary), sort);
    return listed.map((track) => track.id);
  });

  // Saved once at the end, because every place in the library is written.
  const changed = useRef<number[] | null>(null);
  useEffect(
    () => () => {
      if (changed.current) library.saveOrder(changed.current);
    },
    []
  );

  const songs = order.flatMap((id) => {
    const track = tracks.get(id);
    return track ? [{ key: String(id), track }] : [];
  });

  return (
    <View style={styles.screen}>
      <ScreenHeader title="My order" />
      {songs.length > 0 ? (
        <ReorderableSongs
          songs={songs}
          onMove={(from, to) => {
            const next = moved(songs, from, to).map(({ track }) => track.id);
            changed.current = next;
            setOrder(next);
          }}
          header={
            <Text variant="small" tone="muted" style={styles.hint}>
              Drag songs by the handle, or tap it for more ways to move them.
            </Text>
          }
        />
      ) : (
        <EmptyState icon="library-music" title="No songs yet" message="There is nothing to arrange." />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  hint: { paddingHorizontal: 16, paddingBottom: 8 },
});

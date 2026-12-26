import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { ReorderableSongs, type ReorderableSong } from '@/components/ReorderableSongs';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Text } from '@/components/Text';
import { TrackSummary } from '@/components/TrackRow';
import { useCurrentTrack } from '@/hooks/useCurrentTrack';
import { player } from '@/services';
import { useLibrary } from '@/stores/libraryStore';
import { usePlayer } from '@/stores/playerStore';
import { plural } from '@/utils/format';

/** Enough to look ahead and rearrange, also when a library of thousands is playing. */
const SHOWN = 200;

export default function QueueScreen() {
  const current = useCurrentTrack();
  const queue = usePlayer((state) => state.queue);
  const tracks = useLibrary((state) => state.tracks);

  const first = queue.index + 1;
  const upcoming = queue.entries.slice(first, first + SHOWN);
  const rest = queue.entries.length - first - upcoming.length;
  const songs = upcoming.flatMap((entry, i): ReorderableSong[] => {
    const track = tracks.get(entry.trackId);
    if (!track) return [];
    const isNewSection = entry.origin !== upcoming[i - 1]?.origin;
    const title =
      entry.origin === 'user' ? 'Next in queue' : `Next from ${queue.context?.title ?? 'the list'}`;
    return [{ key: String(entry.id), track, heading: isNewSection ? title : undefined }];
  });

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Up next" back="close">
        {songs.length > 0 && (
          <Button label="Clear" kind="secondary" onPress={() => player.clearUpcoming()} style={styles.clear} />
        )}
      </ScreenHeader>
      {current && (
        <>
          <Text variant="label" tone="muted" accessibilityRole="header" style={styles.heading}>
            Now playing
          </Text>
          <View style={styles.current}>
            <TrackSummary track={current} />
          </View>
        </>
      )}
      {songs.length > 0 ? (
        <ReorderableSongs
          songs={songs}
          onMove={(from, to) => player.moveInQueue(first + from, first + to)}
          onPress={(index) => player.jumpTo(upcoming[index]!.id)}
          onRemove={(index) => player.removeFromQueue(upcoming[index]!.id)}
          footer={
            rest > 0 ? (
              <Text variant="small" tone="muted" style={styles.rest}>
                {`and ${plural(rest, 'more song')}`}
              </Text>
            ) : undefined
          }
        />
      ) : (
        <EmptyState
          icon="queue-music"
          title="Nothing follows"
          message="Hold a song or open its menu to add it to the queue."
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  clear: { marginRight: 12 },
  heading: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  current: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingBottom: 8 },
  rest: { textAlign: 'center', paddingVertical: 20 },
});

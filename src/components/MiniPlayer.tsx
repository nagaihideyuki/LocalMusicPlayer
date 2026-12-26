import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { useCurrentTrack } from '@/hooks/useCurrentTrack';
import { usePosition } from '@/hooks/usePosition';
import { player } from '@/services';
import { usePlayer } from '@/stores/playerStore';
import { colors, TOUCH } from '@/theme/theme';

import { Cover } from './Cover';
import { IconButton } from './IconButton';
import { PlayButton } from './PlayButton';
import { Text } from './Text';

function Progress() {
  const position = usePosition();
  const duration = usePlayer((state) => state.duration);
  const progress = duration > 0 ? position / duration : 0;
  return (
    <View style={styles.track}>
      <View style={[styles.progress, { width: `${Math.min(progress, 1) * 100}%` }]} />
    </View>
  );
}

/** Sits above the tab bar as long as there is something in the queue. */
export function MiniPlayer() {
  const router = useRouter();
  const track = useCurrentTrack();
  if (!track) return null;

  return (
    <View style={styles.bar}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open player. ${track.title}, ${track.artist ?? 'Unknown artist'}`}
          android_ripple={{ color: colors.ripple }}
          onPress={() => router.push('/player')}
          style={styles.song}>
          <Cover track={track} size={44} transition={150} />
          <View style={styles.text}>
            <Text variant="label" numberOfLines={1}>
              {track.title}
            </Text>
            <Text variant="small" tone="muted" numberOfLines={1}>
              {track.artist ?? 'Unknown artist'}
            </Text>
          </View>
        </Pressable>
        <PlayButton size={TOUCH} plain />
        <IconButton icon="skip-next" label="Next song" size={30} onPress={() => player.next()} />
      </View>
      <Progress />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.surface },
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  song: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 12,
    paddingVertical: 8,
  },
  text: { flex: 1 },
  track: { height: 2, backgroundColor: colors.line },
  progress: { height: 2, backgroundColor: colors.accent },
});

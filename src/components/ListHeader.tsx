import { StyleSheet, useWindowDimensions, View } from 'react-native';

import type { Track } from '@/db/tracks';
import { formatTotal, plural } from '@/utils/format';

import { Button } from './Button';
import { IconButton } from './IconButton';
import { Text } from './Text';

type Props = {
  tracks: readonly Track[];
  onPlay: () => void;
  onShuffle: () => void;
};

/** How much there is to hear, with the two buttons that start it. */
export function ListHeader({ tracks, onPlay, onShuffle }: Props) {
  const seconds = tracks.reduce((sum, track) => sum + (track.duration ?? 0), 0);
  const isEmpty = tracks.every((track) => track.uri === null);
  const { width, fontScale } = useWindowDimensions();
  const isNarrow = width / fontScale < 360;
  return (
    <View style={styles.header}>
      <Text variant="small" tone="muted" style={styles.count}>
        {plural(tracks.length, 'song')}
        {seconds > 0 && ` · ${formatTotal(seconds)}`}
      </Text>
      {isNarrow ? (
        <IconButton icon="shuffle" label="Shuffle" disabled={isEmpty} onPress={onShuffle} />
      ) : (
        <Button label="Shuffle" icon="shuffle" kind="secondary" disabled={isEmpty} onPress={onShuffle} />
      )}
      <Button label="Play" icon="play-arrow" disabled={isEmpty} onPress={onPlay} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  count: { flex: 1 },
});

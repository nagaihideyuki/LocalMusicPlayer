import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { usePosition } from '@/hooks/usePosition';
import { player } from '@/services';
import { usePlayer } from '@/stores/playerStore';
import { colors } from '@/theme/theme';
import { formatTime } from '@/utils/format';

import { Text } from './Text';

export function SeekBar() {
  const position = usePosition();
  const duration = usePlayer((state) => state.duration);
  // While a finger is on the slider, it follows the finger and not the music.
  const [dragged, setDragged] = useState<number | null>(null);
  const shown = dragged ?? position;

  return (
    <View>
      <Slider
        accessibilityLabel="Position in the song"
        accessibilityValue={{ text: `${formatTime(shown)} of ${formatTime(duration)}` }}
        value={shown}
        minimumValue={0}
        maximumValue={Math.max(duration, 1)}
        disabled={duration === 0}
        minimumTrackTintColor={colors.accent}
        maximumTrackTintColor={colors.muted}
        thumbTintColor={colors.accent}
        tapToSeek
        onSlidingStart={setDragged}
        onValueChange={(value) => setDragged((before) => (before === null ? null : value))}
        onSlidingComplete={(value) => {
          player.seekTo(value);
          setDragged(null);
        }}
        style={styles.slider}
      />
      <View style={styles.times}>
        <Text variant="small" tone="muted" style={styles.time}>
          {formatTime(shown)}
        </Text>
        <Text variant="small" tone="muted" style={styles.time}>
          {duration > 0 ? formatTime(duration) : '-:--'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slider: { width: '100%', height: 44 },
  times: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 14 },
  // Digits of equal width, so that the time does not wobble.
  time: { fontVariant: ['tabular-nums'] },
});

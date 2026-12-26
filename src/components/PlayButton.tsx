import { Pressable, StyleSheet } from 'react-native';

import { player } from '@/services';
import { usePlayer } from '@/stores/playerStore';
import { colors } from '@/theme/theme';

import { Icon } from './Icon';

/** The round play button. Every one in the app shows the same state. */
export function PlayButton({ size, plain = false }: { size: number; plain?: boolean }) {
  const playing = usePlayer((state) => state.playing);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Pause' : 'Play'}
      onPress={() => player.toggle()}
      style={({ pressed }) => [
        styles.button,
        { width: size, height: size, borderRadius: size / 2 },
        !plain && styles.filled,
        pressed && styles.pressed,
      ]}>
      <Icon
        name={playing ? 'pause' : 'play-arrow'}
        size={size * (plain ? 0.67 : 0.56)}
        color={plain ? colors.text : colors.onAccent}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center' },
  filled: { backgroundColor: colors.accent },
  pressed: { opacity: 0.7 },
});

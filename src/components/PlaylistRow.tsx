import { Pressable, StyleSheet, View } from 'react-native';

import type { Track } from '@/db/tracks';
import { colors } from '@/theme/theme';
import { plural } from '@/utils/format';

import { Cover } from './Cover';
import { Icon, type IconName } from './Icon';
import { IconButton } from './IconButton';
import { Text } from './Text';

const SIZE = 56;

type Props = {
  name: string;
  count: number;
  /** Shown as an icon for the two playlists the app keeps itself, otherwise as a cover. */
  image: IconName | Track | undefined;
  onPress: () => void;
  onMenu?: () => void;
};

export function PlaylistRow({ name, count, image, onPress, onMenu }: Props) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${plural(count, 'song')}`}
        android_ripple={{ color: colors.ripple }}
        onPress={onPress}
        onLongPress={onMenu}
        style={styles.main}>
        {typeof image === 'string' ? (
          <View style={styles.icon}>
            <Icon name={image} size={28} color={colors.onAccent} />
          </View>
        ) : (
          <Cover track={image ?? { title: name, artist: null, album: null, artwork: null }} size={SIZE} />
        )}
        <View style={styles.text}>
          <Text numberOfLines={1}>{name}</Text>
          <Text variant="small" tone="muted">
            {plural(count, 'song')}
          </Text>
        </View>
      </Pressable>
      {onMenu && (
        <IconButton
          icon="more-vert"
          label={`More options for ${name}`}
          color={colors.muted}
          onPress={onMenu}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 72,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 8,
  },
  icon: {
    width: SIZE,
    height: SIZE,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  text: { flex: 1 },
});

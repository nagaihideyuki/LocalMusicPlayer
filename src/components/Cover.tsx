import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Track } from '@/db/tracks';
import { resolveUri } from '@/library/appStorage';
import { colors, sleeves } from '@/theme/theme';

type Props = {
  track: Pick<Track, 'artwork' | 'album' | 'artist' | 'title'> | undefined;
  size: number;
  radius?: number;
  /** Milliseconds to fade from one cover to the next. */
  transition?: number;
  style?: StyleProp<ViewStyle>;
};

/** The same album always gets the same color. */
function sleeveColor(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum = (sum * 31 + name.charCodeAt(i)) % 9973;
  return sleeves[sum % sleeves.length]!;
}

/** Cover of a song, or a record in a plain sleeve when it has none. */
export function Cover({ track, size, radius = 6, transition = 0, style }: Props) {
  const shape = { width: size, height: size, borderRadius: radius };
  const name = track?.album ?? track?.artist ?? track?.title ?? '';
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.sleeve, shape, { backgroundColor: sleeveColor(name) }, style]}>
      <View style={[styles.record, { width: size * 0.74, height: size * 0.74 }]}>
        <View style={[styles.groove, { width: size * 0.5, height: size * 0.5 }]}>
          <View style={[styles.label, { width: size * 0.22, height: size * 0.22 }]} />
        </View>
      </View>
      {track?.artwork && (
        <Image
          source={{ uri: resolveUri(track.artwork) }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={transition}
          // Without a key, a row that is reused while scrolling shows the last song's cover.
          recyclingKey={transition ? undefined : track.artwork}
          cachePolicy="memory"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sleeve: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  record: {
    borderRadius: 999,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groove: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(244, 240, 234, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { borderRadius: 999, backgroundColor: colors.accent, opacity: 0.85 },
});

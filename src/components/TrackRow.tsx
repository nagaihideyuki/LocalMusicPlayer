import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { currentEntry } from '@/audio/queue';
import type { Track } from '@/db/tracks';
import { usePlayer } from '@/stores/playerStore';
import { colors } from '@/theme/theme';
import { formatTime } from '@/utils/format';

import { Cover } from './Cover';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { Text } from './Text';

export const COVER = 48;

/** Artist and length, or what is wrong with the file. */
export function describeTrack(track: Track): string {
  if (track.uri === null) return 'File missing';
  const artist = track.artist ?? 'Unknown artist';
  return track.duration === null ? artist : `${artist} · ${formatTime(track.duration)}`;
}

/** Cover, title and artist. Marks the song that is playing. */
export function TrackSummary({ track, selected }: { track: Track; selected?: boolean }) {
  const isCurrent = usePlayer((state) => currentEntry(state.queue)?.trackId === track.id);
  const isPlaying = usePlayer((state) => state.playing);
  return (
    <>
      <View>
        <Cover track={track} size={COVER} />
        {(selected || isCurrent) && (
          <View style={[styles.badge, selected && styles.selectedBadge]}>
            <Icon
              name={selected ? 'check' : isPlaying ? 'graphic-eq' : 'pause'}
              size={24}
              color={selected ? colors.onAccent : colors.accent}
            />
          </View>
        )}
      </View>
      <View style={[styles.text, track.uri === null && styles.missing]}>
        <Text numberOfLines={1} tone={isCurrent ? 'accent' : 'text'}>
          {track.title}
        </Text>
        <Text variant="small" tone="muted" numberOfLines={1}>
          {describeTrack(track)}
        </Text>
      </View>
    </>
  );
}

type Props = {
  track: Track;
  onPress: (track: Track) => void;
  onLongPress?: (track: Track) => void;
  /** Leaves out the menu button when not given. */
  onMenu?: (track: Track) => void;
  /** Given while songs are being selected: a tap then selects instead of playing. */
  selected?: boolean;
};

export const TrackRow = memo(function TrackRow({
  track,
  onPress,
  onLongPress,
  onMenu,
  selected,
}: Props) {
  const isSelecting = selected !== undefined;
  return (
    <View style={[styles.row, selected && styles.selected]}>
      <Pressable
        accessibilityRole={isSelecting ? 'checkbox' : 'button'}
        accessibilityLabel={`${track.title}, ${describeTrack(track)}`}
        accessibilityState={isSelecting ? { checked: selected } : undefined}
        accessibilityHint={onLongPress && !isSelecting ? 'Hold to select several songs' : undefined}
        android_ripple={{ color: colors.ripple }}
        onPress={() => onPress(track)}
        onLongPress={onLongPress && (() => onLongPress(track))}
        style={styles.main}>
        <TrackSummary track={track} selected={selected} />
      </Pressable>
      {onMenu && !isSelecting && (
        <IconButton
          icon="more-vert"
          label={`More options for ${track.title}`}
          color={colors.muted}
          onPress={() => onMenu(track)}
        />
      )}
    </View>
  );
});

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  selected: { backgroundColor: colors.surface },
  main: {
    flex: 1,
    minHeight: 64,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  badge: {
    ...StyleSheet.absoluteFill,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(20, 18, 16, 0.72)',
  },
  selectedBadge: { backgroundColor: colors.accent },
  text: { flex: 1 },
  missing: { opacity: 0.45 },
});

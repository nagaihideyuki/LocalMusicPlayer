import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { RepeatMode } from '@/audio/queue';
import { Button } from '@/components/Button';
import { Cover } from '@/components/Cover';
import type { IconName } from '@/components/Icon';
import { IconButton } from '@/components/IconButton';
import { PlayButton } from '@/components/PlayButton';
import { SeekBar } from '@/components/SeekBar';
import { useSongSheets } from '@/components/SongSheets';
import { Text } from '@/components/Text';
import { useCurrentTrack } from '@/hooks/useCurrentTrack';
import { library, player } from '@/services';
import { useLibrary } from '@/stores/libraryStore';
import { usePlayer } from '@/stores/playerStore';
import { colors } from '@/theme/theme';

const REPEAT: Record<RepeatMode, { icon: IconName; label: string }> = {
  off: { icon: 'repeat', label: 'Repeat is off' },
  all: { icon: 'repeat', label: 'Repeats all songs' },
  one: { icon: 'repeat-one', label: 'Repeats this song' },
};

/** Height of everything but the cover, with a title of two lines. */
const AROUND_COVER = 400;

export default function PlayerScreen() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const track = useCurrentTrack();
  const shuffle = usePlayer((state) => state.queue.shuffle);
  const repeat = usePlayer((state) => state.queue.repeat);
  const source = usePlayer((state) => state.queue.context?.title);
  const isLiked = useLibrary((state) => track !== undefined && state.liked.has(track.id));
  const { sheets, openMenu } = useSongSheets();

  const isEmpty = track === undefined;
  useEffect(() => {
    if (isEmpty) router.back();
  }, [isEmpty, router]);
  if (!track) return null;

  // On short screens the cover gives way, so that no button is out of sight.
  const free = height - insets.top - insets.bottom - AROUND_COVER;
  const cover = Math.min(width - 48, 460, Math.max(free, 140));
  return (
    <ScrollView
      bounces={false}
      contentContainerStyle={[
        styles.screen,
        { paddingTop: insets.top + 4, paddingBottom: insets.bottom + 12 },
      ]}>
      <View style={styles.header}>
        <IconButton icon="expand-more" label="Close player" size={32} onPress={router.back} />
        <View style={styles.source}>
          <Text variant="small" tone="muted">
            Playing from
          </Text>
          <Text variant="label" numberOfLines={1}>
            {source ?? 'Queue'}
          </Text>
        </View>
        <IconButton icon="more-vert" label="Song options" onPress={() => openMenu(track)} />
      </View>

      <Cover track={track} size={cover} radius={12} transition={200} style={styles.cover} />

      <View style={styles.controls}>
        <View style={styles.song}>
          <View style={styles.names}>
            <Text variant="title" numberOfLines={2} accessibilityLiveRegion="polite">
              {track.title}
            </Text>
            <Text tone="muted" numberOfLines={1}>
              {track.artist ?? 'Unknown artist'}
            </Text>
          </View>
          <IconButton
            icon={isLiked ? 'favorite' : 'favorite-border'}
            label="Like"
            selected={isLiked}
            size={28}
            color={isLiked ? colors.accent : colors.text}
            onPress={() => library.toggleLike(track.id)}
          />
        </View>

        <SeekBar />

        <View style={styles.buttons}>
          <IconButton
            icon="shuffle"
            label="Shuffle"
            selected={shuffle}
            color={shuffle ? colors.accent : colors.muted}
            onPress={() => player.toggleShuffle()}
          />
          <IconButton icon="skip-previous" label="Previous song" size={40} onPress={() => player.previous()} />
          <PlayButton size={72} />
          <IconButton icon="skip-next" label="Next song" size={40} onPress={() => player.next()} />
          <IconButton
            icon={REPEAT[repeat].icon}
            label={REPEAT[repeat].label}
            selected={repeat !== 'off'}
            color={repeat === 'off' ? colors.muted : colors.accent}
            onPress={() => player.cycleRepeat()}
          />
        </View>

        <View style={styles.more}>
          <Button label="Lyrics" icon="lyrics" kind="secondary" onPress={() => router.push('/lyrics')} />
          <Button label="Up next" icon="queue-music" kind="secondary" onPress={() => router.push('/queue')} />
        </View>
      </View>
      {sheets}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  header: { width: '100%', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  source: { flex: 1, alignItems: 'center' },
  cover: { elevation: 8 },
  controls: { width: '100%', maxWidth: 520, paddingHorizontal: 12, gap: 10 },
  song: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12 },
  names: { flex: 1, gap: 2 },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  more: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginTop: 4 },
});

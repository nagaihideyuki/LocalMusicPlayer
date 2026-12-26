import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { PlainLyrics, SyncedLyrics } from '@/components/LyricsView';
import { PlayButton } from '@/components/PlayButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SeekBar } from '@/components/SeekBar';
import { useCurrentTrack } from '@/hooks/useCurrentTrack';
import { useLyrics } from '@/hooks/useLyrics';
import { player } from '@/services';

export default function LyricsScreen() {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const track = useCurrentTrack();

  const isEmpty = track === undefined;
  useEffect(() => {
    if (isEmpty) router.back();
  }, [isEmpty, router]);
  if (!track) return null;

  return (
    <View style={styles.screen}>
      <ScreenHeader title={track.title} detail={track.artist ?? 'Unknown artist'} back="close" />
      <View style={styles.lyrics}>
        <LyricsOfTrack key={track.id} trackId={track.id} />
      </View>
      <View style={[styles.controls, { paddingBottom: bottom + 12 }]}>
        <SeekBar />
        <View style={styles.buttons}>
          <IconButton icon="skip-previous" label="Previous song" size={40} onPress={() => player.previous()} />
          <PlayButton size={64} />
          <IconButton icon="skip-next" label="Next song" size={40} onPress={() => player.next()} />
        </View>
      </View>
    </View>
  );
}

function LyricsOfTrack({ trackId }: { trackId: number }) {
  const lyrics = useLyrics(trackId);
  if (lyrics === undefined) return null;
  if (lyrics?.kind === 'synced') return <SyncedLyrics lines={lyrics.lines} />;
  if (lyrics?.kind === 'plain') return <PlainLyrics lines={lyrics.lines} />;
  return (
    <EmptyState
      icon="lyrics"
      title="No lyrics available"
      message="There are none in the tags of this song, and no .lrc file is next to it."
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  lyrics: { flex: 1 },
  controls: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 4 },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24 },
});

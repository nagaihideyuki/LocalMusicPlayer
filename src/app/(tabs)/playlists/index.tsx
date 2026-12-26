import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { PlaylistRow } from '@/components/PlaylistRow';
import { usePlaylistSheets } from '@/components/PlaylistSheets';
import { PromptDialog } from '@/components/PromptDialog';
import { ScreenHeader } from '@/components/ScreenHeader';
import type { Playlist } from '@/db/playlists';
import { recentlyPlayed } from '@/library/arrange';
import { library } from '@/services';
import { useLibrary } from '@/stores/libraryStore';

export default function PlaylistsScreen() {
  const router = useRouter();
  const playlists = useLibrary((state) => state.playlists);
  const tracks = useLibrary((state) => state.tracks);
  const [isNaming, setIsNaming] = useState(false);
  const { sheets, openMenu } = usePlaylistSheets();

  const liked = playlists.find((playlist) => playlist.kind === 'liked');
  const own = playlists.filter((playlist) => playlist.kind === 'user');
  const recent = recentlyPlayed(tracks.values());
  const coverOf = (playlist: Playlist) => {
    const songs = playlist.trackIds.map((id) => tracks.get(id));
    return songs.find((track) => track?.artwork) ?? songs[0];
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Playlists" back="none">
        <IconButton icon="add" label="New playlist" size={28} onPress={() => setIsNaming(true)} />
      </ScreenHeader>
      <FlatList
        data={own}
        keyExtractor={(playlist) => String(playlist.id)}
        renderItem={({ item }) => (
          <PlaylistRow
            name={item.name}
            count={item.trackIds.length}
            image={coverOf(item)}
            onPress={() => router.push(`/playlists/${item.id}`)}
            onMenu={() => openMenu(item)}
          />
        )}
        ListHeaderComponent={
          <>
            {liked && (
              <PlaylistRow
                name={liked.name}
                count={liked.trackIds.length}
                image="favorite"
                onPress={() => router.push(`/playlists/${liked.id}`)}
              />
            )}
            {recent.length > 0 && (
              <PlaylistRow
                name="Recently played"
                count={recent.length}
                image="history"
                onPress={() => router.push('/playlists/recent')}
              />
            )}
          </>
        }
        ListEmptyComponent={
          <EmptyState
            icon="queue-music"
            title="No playlists of your own"
            message="Collect songs in a playlist. They stay in your library as well."
            action={{ label: 'New playlist', onPress: () => setIsNaming(true) }}
          />
        }
        contentContainerStyle={styles.list}
      />
      {isNaming && (
        <PromptDialog
          title="New playlist"
          confirmLabel="Create"
          onSubmit={(name) => router.push(`/playlists/${library.createPlaylist(name)}`)}
          onClose={() => setIsNaming(false)}
        />
      )}
      {sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingBottom: 24 },
});

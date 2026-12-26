import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import * as actions from '@/actions';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { List } from '@/components/List';
import { ListHeader } from '@/components/ListHeader';
import { usePlaylistSheets } from '@/components/PlaylistSheets';
import { ReorderableSongs } from '@/components/ReorderableSongs';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SelectionActions, SelectionHeader } from '@/components/SelectionBar';
import { useSongSheets } from '@/components/SongSheets';
import { TrackRow } from '@/components/TrackRow';
import type { Playlist } from '@/db/playlists';
import type { Track } from '@/db/tracks';
import { useBackHandler } from '@/hooks/useBackHandler';
import { useSelection } from '@/hooks/useSelection';
import { recentlyPlayed } from '@/library/arrange';
import { library, player } from '@/services';
import { useLibrary } from '@/stores/libraryStore';
import { moved } from '@/utils/list';

const ofPlaylist = (playlist: Playlist, tracks: ReadonlyMap<number, Track>) =>
  playlist.trackIds.flatMap((id) => tracks.get(id) ?? []);

/** One playlist, or under the id "recent" what was played lately. */
export default function PlaylistScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const playlist = useLibrary((state) => state.playlists.find((list) => String(list.id) === id));
  const tracks = useLibrary((state) => state.tracks);
  const [isEditing, setIsEditing] = useState(false);
  const stopEditing = useCallback(() => setIsEditing(false), []);
  useBackHandler(isEditing, stopEditing);
  const selection = useSelection();
  const songSheets = useSongSheets(playlist);
  const playlistSheets = usePlaylistSheets({
    onEdit: () => setIsEditing(true),
    onDeleted: router.back,
  });

  if (!playlist && id !== 'recent') {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Playlist" />
        <EmptyState icon="queue-music" title="Not found" message="This playlist does not exist any more." />
      </View>
    );
  }

  const songs = playlist ? ofPlaylist(playlist, tracks) : recentlyPlayed(tracks.values());
  const title = playlist?.name ?? 'Recently played';

  if (playlist && isEditing && songs.length > 0) {
    const setOrder = (order: Track[]) =>
      library.setPlaylistTracks(playlist.id, order.map((track) => track.id));
    return (
      <View style={styles.screen}>
        <ScreenHeader title={title} onBack={stopEditing}>
          <Button label="Done" kind="secondary" onPress={stopEditing} style={styles.done} />
        </ScreenHeader>
        <ReorderableSongs
          songs={songs.map((track) => ({ key: String(track.id), track }))}
          onMove={(from, to) => setOrder(moved(songs, from, to))}
          onRemove={(index) => actions.removeFromPlaylist(playlist, [songs[index]!.id])}
        />
      </View>
    );
  }

  const ids = songs.map((track) => track.id);
  const context = playlist
    ? { kind: 'playlist' as const, title, playlistId: playlist.id }
    : { kind: 'library' as const, title };
  const onPress = (track: Track) => {
    if (selection.isActive) selection.toggle(track.id);
    else if (track.uri === null) songSheets.openMenu(track);
    else player.playList(ids, context, { startIndex: songs.indexOf(track) });
  };

  return (
    <View style={styles.screen}>
      {selection.isActive ? (
        <SelectionHeader selection={selection} all={ids} />
      ) : (
        <ScreenHeader title={title}>
          {playlist && (
            <>
              <IconButton
                icon="add"
                label="Add songs"
                onPress={() => router.push(`/add-songs/${playlist.id}`)}
              />
              <IconButton
                icon="more-vert"
                label="Playlist options"
                onPress={() => playlistSheets.openMenu(playlist)}
              />
            </>
          )}
        </ScreenHeader>
      )}

      <List
        data={songs}
        keyExtractor={(track) => String(track.id)}
        extraData={selection.ids}
        renderItem={({ item }) => (
          <TrackRow
            track={item}
            selected={selection.isActive ? selection.ids.has(item.id) : undefined}
            onPress={onPress}
            onLongPress={(track) => selection.toggle(track.id)}
            onMenu={songSheets.openMenu}
          />
        )}
        ListHeaderComponent={
          songs.length > 0 ? (
            <ListHeader
              tracks={songs}
              onPlay={() => player.playList(ids, context, { shuffle: false })}
              onShuffle={() => player.playList(ids, context, { shuffle: true })}
            />
          ) : null
        }
        ListEmptyComponent={
          playlist ? (
            <EmptyState
              icon={playlist.kind === 'liked' ? 'favorite-border' : 'queue-music'}
              title={playlist.kind === 'liked' ? 'No liked songs yet' : 'This playlist is empty'}
              message={
                playlist.kind === 'liked'
                  ? 'Tap the heart in the player to collect songs here.'
                  : 'Pick songs from your library to fill it.'
              }
              action={{
                label: 'Add songs',
                onPress: () => router.push(`/add-songs/${playlist.id}`),
              }}
            />
          ) : (
            <EmptyState icon="history" title="Nothing yet" message="Songs you hear show up here." />
          )
        }
      />

      {selection.isActive && (
        <SelectionActions
          selection={selection}
          actions={[
            { icon: 'playlist-play', label: 'Play next', run: actions.playNext },
            { icon: 'queue-music', label: 'Queue', run: actions.addToQueue },
            { icon: 'playlist-add', label: 'Playlist', run: songSheets.addToPlaylist },
            ...(playlist
              ? [
                  {
                    icon: 'playlist-remove' as const,
                    label: 'Remove',
                    run: (selected: number[]) => actions.removeFromPlaylist(playlist, selected),
                  },
                ]
              : []),
          ]}
        />
      )}
      {songSheets.sheets}
      {playlistSheets.sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  done: { marginRight: 12 },
});

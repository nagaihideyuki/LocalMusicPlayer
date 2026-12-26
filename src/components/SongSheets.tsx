import { useRouter } from 'expo-router';
import { useState } from 'react';

import * as actions from '@/actions';
import type { Playlist } from '@/db/playlists';
import type { Track } from '@/db/tracks';
import type { FilterKind } from '@/library/arrange';
import { library } from '@/services';
import { useLibrary } from '@/stores/libraryStore';
import { setFilter, setQuery } from '@/stores/songsViewStore';
import { showToast } from '@/stores/toastStore';
import { plural } from '@/utils/format';

import { PromptDialog } from './PromptDialog';
import { Sheet, SheetRow, SheetTitle, useSheet } from './Sheet';
import { describeTrack } from './TrackRow';

/** The menu of a song and the playlist picker. Render `sheets` once on the screen that uses them. */
export function useSongSheets(playlist?: Playlist) {
  const menu = useSheet<number>();
  const picker = useSheet<readonly number[]>();
  const [naming, setNaming] = useState<readonly number[] | null>(null);

  const sheets = (
    <>
      <TrackMenu
        isOpen={menu.isOpen}
        onClose={menu.onClose}
        trackId={menu.about}
        playlist={playlist}
        onAddToPlaylist={(id) => picker.open([id])}
      />
      <PlaylistPicker
        isOpen={picker.isOpen}
        onClose={picker.onClose}
        trackIds={picker.about ?? []}
        onNew={setNaming}
      />
      {naming && (
        <PromptDialog
          title="New playlist"
          confirmLabel="Create"
          onSubmit={(name) => {
            library.createPlaylist(name, naming);
            showToast(`${plural(naming.length, 'song')} added to ${name}.`);
          }}
          onClose={() => setNaming(null)}
        />
      )}
    </>
  );
  return { sheets, openMenu: (track: Track) => menu.open(track.id), addToPlaylist: picker.open };
}

type TrackMenuProps = {
  isOpen: boolean;
  onClose: () => void;
  trackId: number | undefined;
  playlist?: Playlist;
  onAddToPlaylist: (id: number) => void;
};

function TrackMenu({ isOpen, onClose, trackId, playlist, onAddToPlaylist }: TrackMenuProps) {
  const router = useRouter();
  const track = useLibrary((state) => state.tracks.get(trackId ?? 0));
  const isLiked = useLibrary((state) => state.liked.has(trackId ?? 0));
  if (!track) return null;
  const { id, artist, album } = track;
  const isThere = track.uri !== null;

  const showAll = (kind: FilterKind, value: string) => {
    setQuery('');
    setFilter({ kind, value });
    router.dismissTo('/');
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      header={<SheetTitle title={track.title} detail={describeTrack(track)} />}>
      {isThere && (
        <>
          <SheetRow icon="playlist-play" label="Play next" onPress={() => actions.playNext([id])} />
          <SheetRow icon="queue-music" label="Add to queue" onPress={() => actions.addToQueue([id])} />
        </>
      )}
      <SheetRow
        icon={isLiked ? 'favorite' : 'favorite-border'}
        label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
        onPress={() => library.toggleLike(id)}
      />
      <SheetRow icon="playlist-add" label="Add to playlist" onPress={() => onAddToPlaylist(id)} />
      {playlist?.kind === 'user' && (
        <SheetRow
          icon="playlist-remove"
          label="Remove from this playlist"
          onPress={() => actions.removeFromPlaylist(playlist, [id])}
        />
      )}
      {artist && (
        <SheetRow
          icon="person"
          label="Go to artist"
          detail={artist}
          onPress={() => showAll('artist', artist)}
        />
      )}
      {album && (
        <SheetRow
          icon="album"
          label="Go to album"
          detail={album}
          onPress={() => showAll('album', album)}
        />
      )}
      <SheetRow icon="edit" label="Edit details" onPress={() => router.push(`/track/${id}`)} />
      {track.status === 'hidden' ? (
        <SheetRow
          icon="visibility"
          label="Show in Songs again"
          onPress={() => actions.restore([id])}
        />
      ) : (
        <SheetRow icon="visibility-off" label="Hide from Songs" onPress={() => actions.hide([id])} />
      )}
      <SheetRow
        icon="remove-circle-outline"
        label="Remove from library"
        onPress={() => actions.removeFromLibrary([id])}
      />
      {isThere && (
        <SheetRow
          danger
          icon="delete-forever"
          label="Delete file from device"
          onPress={() => actions.deleteFiles([id])}
        />
      )}
    </Sheet>
  );
}

type PlaylistPickerProps = {
  isOpen: boolean;
  onClose: () => void;
  trackIds: readonly number[];
  onNew: (trackIds: readonly number[]) => void;
};

function PlaylistPicker({ isOpen, onClose, trackIds, onNew }: PlaylistPickerProps) {
  const playlists = useLibrary((state) => state.playlists);
  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      header={<SheetTitle title={`Add ${plural(trackIds.length, 'song')} to`} />}>
      <SheetRow icon="add" label="New playlist" onPress={() => onNew(trackIds)} />
      {playlists.map((playlist) => (
        <SheetRow
          key={playlist.id}
          icon={playlist.kind === 'liked' ? 'favorite' : 'queue-music'}
          label={playlist.name}
          detail={plural(playlist.trackIds.length, 'song')}
          onPress={() => actions.addToPlaylist(playlist, trackIds)}
        />
      ))}
    </Sheet>
  );
}

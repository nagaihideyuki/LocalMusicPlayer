import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import type { Playlist } from '@/db/playlists';
import { library } from '@/services';
import { plural } from '@/utils/format';

import { PromptDialog } from './PromptDialog';
import { Sheet, SheetRow, SheetTitle, useSheet } from './Sheet';

type Options = {
  /** Offers to reorder the songs. */
  onEdit?: () => void;
  onDeleted?: () => void;
};

/** The menu of a playlist, with renaming and deleting. Render `sheets` once on the screen. */
export function usePlaylistSheets({ onEdit, onDeleted }: Options = {}) {
  const router = useRouter();
  const menu = useSheet<Playlist>();
  const [renaming, setRenaming] = useState<Playlist | null>(null);
  const playlist = menu.about;

  const confirmDelete = ({ id, name }: Playlist) => {
    Alert.alert(`Delete “${name}”?`, 'The songs in it stay in your library.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          onDeleted?.();
          library.deletePlaylist(id);
        },
      },
    ]);
  };

  const sheets = (
    <>
      {playlist && (
        <Sheet
          isOpen={menu.isOpen}
          onClose={menu.onClose}
          header={
            <SheetTitle title={playlist.name} detail={plural(playlist.trackIds.length, 'song')} />
          }>
          <SheetRow
            icon="add"
            label="Add songs"
            onPress={() => router.push(`/add-songs/${playlist.id}`)}
          />
          {onEdit && playlist.trackIds.length > 0 && (
            <SheetRow icon="drag-handle" label="Reorder and remove songs" onPress={onEdit} />
          )}
          {playlist.kind === 'user' && (
            <>
              <SheetRow icon="edit" label="Rename" onPress={() => setRenaming(playlist)} />
              <SheetRow
                danger
                icon="delete"
                label="Delete playlist"
                onPress={() => confirmDelete(playlist)}
              />
            </>
          )}
        </Sheet>
      )}
      {renaming && (
        <PromptDialog
          title="Rename playlist"
          confirmLabel="Rename"
          initialValue={renaming.name}
          onSubmit={(name) => library.renamePlaylist(renaming.id, name)}
          onClose={() => setRenaming(null)}
        />
      )}
    </>
  );
  return { sheets, openMenu: menu.open };
}

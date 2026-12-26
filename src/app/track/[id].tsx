import type { File } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Cover } from '@/components/Cover';
import { EmptyState } from '@/components/EmptyState';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Text } from '@/components/Text';
import type { Track } from '@/db/tracks';
import { pickImage } from '@/library/devicePlatform';
import { library } from '@/services';
import { showToast } from '@/stores/toastStore';
import { colors, TOUCH } from '@/theme/theme';
import { describeError, formatSize, formatTime } from '@/utils/format';

export default function EditTrackScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // A copy, so that a scan in the background does not change the form while someone types.
  const [track] = useState(() => library.getTrack(Number(id)));
  if (track) return <Form track={track} />;
  return (
    <View style={styles.screen}>
      <ScreenHeader title="Edit details" back="close" />
      <EmptyState icon="music-off" title="Not found" message="This song is no longer in the library." />
    </View>
  );
}

function Form({ track }: { track: Track }) {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist ?? '');
  const [album, setAlbum] = useState(track.album ?? '');
  const [artwork, setArtwork] = useState(track.artwork);
  // Copied into the app only when the form is saved.
  const [picked, setPicked] = useState<File | null>(null);

  const chooseCover = async () => {
    const image = await pickImage();
    if (image) setPicked(image);
  };

  const useFileTags = () => {
    const own = library.getFileTags(track.id);
    if (!own) return;
    setTitle(own.title);
    setArtist(own.artist ?? '');
    setAlbum(own.album ?? '');
    setArtwork(own.artwork);
    setPicked(null);
  };

  const save = async () => {
    const own = library.getFileTags(track.id);
    if (!own) return router.back();
    // What equals the file's own tag is not an edit, so that a better tag shows up later.
    const edited = (text: string, fromFile: string | null) =>
      text.trim() === (fromFile ?? '') ? null : text.trim();
    try {
      const cover = picked ? await library.saveCover(await picked.bytes()) : artwork;
      library.editTrack(track.id, {
        title: edited(title, own.title) || null,
        artist: edited(artist, own.artist),
        album: edited(album, own.album),
        artwork: cover === own.artwork ? null : (cover ?? ''),
      });
    } catch (error) {
      return showToast(`The details could not be saved. ${describeError(error)}`);
    }
    router.back();
    showToast('Details saved. The file itself was not changed.');
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Edit details" back="close">
        <Button label="Save" onPress={save} style={styles.save} />
      </ScreenHeader>
      <KeyboardAvoidingView behavior="padding" style={styles.screen}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.form, { paddingBottom: bottom + 24 }]}>
          <View style={styles.cover}>
            <Cover track={{ title, artist, album, artwork: picked ? picked.uri : artwork }} size={128} />
            <View style={styles.coverButtons}>
              <Button label="Choose cover" icon="image" kind="secondary" onPress={chooseCover} />
              {(picked || artwork) && (
                <Button
                  label="Remove cover"
                  kind="secondary"
                  onPress={() => {
                    setPicked(null);
                    setArtwork(null);
                  }}
                />
              )}
            </View>
          </View>
          <Field label="Title" value={title} onChange={setTitle} />
          <Field label="Artist" value={artist} onChange={setArtist} />
          <Field label="Album" value={album} onChange={setAlbum} />
          <Button
            label="Use the details stored in the file"
            icon="restore"
            kind="secondary"
            onPress={useFileTags}
          />
          <Text variant="small" tone="muted">
            {[
              `${track.folder}/${track.fileName}`,
              track.size && formatSize(track.size),
              track.duration && formatTime(track.duration),
              track.playCount > 0 && `played ${track.playCount}×`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function Field(props: { label: string; value: string; onChange: (text: string) => void }) {
  return (
    <View style={styles.field}>
      <Text variant="label" tone="muted">
        {props.label}
      </Text>
      <TextInput
        accessibilityLabel={props.label}
        value={props.value}
        onChangeText={props.onChange}
        selectionColor={colors.accent}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  save: { marginRight: 12 },
  form: { padding: 16, gap: 18, width: '100%', maxWidth: 560, alignSelf: 'center' },
  cover: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  coverButtons: { flex: 1, gap: 10, alignItems: 'flex-start' },
  field: { gap: 6 },
  input: {
    minHeight: TOUCH,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 16,
  },
});

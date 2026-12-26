import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import * as actions from '@/actions';
import { Button } from '@/components/Button';
import { Icon, type IconName } from '@/components/Icon';
import { IconButton } from '@/components/IconButton';
import { describeProgress, ProgressBar } from '@/components/ImportStatus';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Text } from '@/components/Text';
import type { Source } from '@/db/sources';
import { pickFolder, pickSongs, songsInFolder } from '@/library/devicePlatform';
import { locateDocument } from '@/library/fileKey';
import {
  canScanDevice,
  getAudioPermission,
  requestAudioPermission,
  type AudioPermission,
} from '@/library/mediaLibrary';
import { library } from '@/services';
import { useLibrary } from '@/stores/libraryStore';
import { colors, TOUCH } from '@/theme/theme';
import { formatAgo, plural } from '@/utils/format';

const SOURCE_ICONS: Record<Source['kind'], IconName> = {
  folder: 'folder',
  device: 'smartphone',
  files: 'audio-file',
};

async function addFolder() {
  const folder = await pickFolder();
  if (!folder) return;
  // iOS takes back the access to the folder when the app closes, so its songs are copied.
  if (Platform.OS !== 'android') {
    return actions.runImport(async () => library.importFiles(songsInFolder(folder)));
  }
  const { folder: parent, name } = locateDocument(folder.uri);
  const source = { kind: 'folder' as const, uri: folder.uri, name: name || parent };
  return actions.runImport(() => library.addSource(source));
}

async function addFiles() {
  const uris = await pickSongs();
  if (uris.length > 0) await actions.runImport(() => library.importFiles(uris));
}

function confirmRemoval(source: Source) {
  const count = library.countTracksOnlyIn(source.id);
  const files =
    source.kind === 'files'
      ? 'The copies in this app are deleted. The originals stay where they are.'
      : 'No file is deleted.';
  Alert.alert(
    `Remove “${source.name}”?`,
    `${plural(count, 'song')} will leave the library, also in playlists. ${files}`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => library.removeSource(source.id) },
    ]
  );
}

export default function ImportScreen() {
  const router = useRouter();
  const sources = useLibrary((state) => state.sources);
  const progress = useLibrary((state) => state.progress);
  const lastImport = useLibrary((state) => state.lastImport);
  const [refusal, setRefusal] = useState<AudioPermission | null>(null);
  const isImporting = progress !== null;

  const scanDevice = async () => {
    let permission = await getAudioPermission();
    if (permission !== 'granted') permission = await requestAudioPermission();
    setRefusal(permission === 'granted' ? null : permission);
    if (permission !== 'granted') return;
    const source = { kind: 'device' as const, uri: 'device', name: 'This device' };
    await actions.runImport(() => library.addSource(source));
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Add music" back="none" />
      <ScrollView contentContainerStyle={styles.content}>
        {progress ? (
          <View style={styles.card}>
            <Text variant="label" accessibilityLiveRegion="polite">
              {describeProgress(progress)}
            </Text>
            <ProgressBar progress={progress} />
            <View style={styles.cardRow}>
              <Text variant="small" tone="muted" style={styles.grow}>
                You can already play what has been found.
              </Text>
              <Button label="Stop" kind="secondary" onPress={() => library.cancelImport()} />
            </View>
          </View>
        ) : (
          <View style={styles.ways}>
            <Way
              icon="create-new-folder"
              title="Choose a folder"
              detail={
                canScanDevice
                  ? 'Songs in it and in all folders inside it'
                  : 'Copies the songs in it into the app'
              }
              onPress={addFolder}
            />
            {canScanDevice && (
              <Way
                icon="smartphone"
                title="Scan this device"
                detail="All songs of 30 seconds or more. Needs access to audio files."
                onPress={scanDevice}
              />
            )}
            <Way
              icon="audio-file"
              title="Import single files"
              detail="Copies them into the app"
              onPress={addFiles}
            />
          </View>
        )}

        {refusal && !isImporting && (
          <View style={styles.card}>
            <Text variant="label">Access to audio files was not allowed</Text>
            <Text variant="small" tone="muted">
              {refusal === 'blocked'
                ? 'Android will not ask again. Turn on “Music and audio” in the permissions of this app, or choose a folder instead, which needs no permission.'
                : 'Without it the device cannot be scanned. Choosing a folder needs no permission.'}
            </Text>
            {refusal === 'blocked' && (
              <Button
                label="Open settings"
                kind="secondary"
                onPress={() => {
                  setRefusal(null);
                  void Linking.openSettings();
                }}
                style={styles.start}
              />
            )}
          </View>
        )}

        {lastImport && !isImporting && (
          <View style={styles.card} accessibilityLiveRegion="polite">
            <Text variant="label">Last import</Text>
            <Text variant="small" tone="muted">
              {actions.describeImport(lastImport)}
            </Text>
            {lastImport.failures.slice(0, 5).map(({ name, reason }) => (
              <Text key={name} variant="small" tone="danger">
                {name}: {reason}
              </Text>
            ))}
            {lastImport.failures.length > 5 && (
              <Text variant="small" tone="danger">
                And {lastImport.failures.length - 5} more
              </Text>
            )}
          </View>
        )}

        {sources.length > 0 && (
          <View>
            <View style={styles.sectionHeader}>
              <Text variant="heading" accessibilityRole="header" style={styles.grow}>
                Your sources
              </Text>
              <Button
                label="Scan again"
                icon="refresh"
                kind="secondary"
                disabled={isImporting}
                onPress={actions.rescan}
              />
            </View>
            {sources.map((source) => (
              <View key={source.id} style={styles.source}>
                <Icon name={SOURCE_ICONS[source.kind]} color={colors.muted} />
                <View style={styles.grow}>
                  <Text numberOfLines={1}>{source.name}</Text>
                  <Text variant="small" tone="muted">
                    {plural(source.trackCount, 'song')}
                    {source.scannedAt !== null && ` · scanned ${formatAgo(source.scannedAt)}`}
                  </Text>
                </View>
                <IconButton
                  icon="delete-outline"
                  label={`Remove ${source.name}`}
                  color={colors.muted}
                  disabled={isImporting}
                  onPress={() => confirmRemoval(source)}
                />
              </View>
            ))}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hidden and removed songs"
          android_ripple={{ color: colors.ripple }}
          onPress={() => router.push('/hidden')}
          style={styles.link}>
          <Icon name="visibility-off" color={colors.muted} />
          <View style={styles.grow}>
            <Text>Hidden and removed songs</Text>
            <Text variant="small" tone="muted">
              Bring songs back, and look at duplicates and missing files
            </Text>
          </View>
          <Icon name="chevron-right" color={colors.muted} />
        </Pressable>
      </ScrollView>
    </View>
  );
}

type WayProps = { icon: IconName; title: string; detail: string; onPress: () => Promise<unknown> };

function Way({ icon, title, detail, onPress }: WayProps) {
  return (
    <View style={styles.way}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${detail}`}
        android_ripple={{ color: colors.ripple }}
        onPress={onPress}
        style={styles.wayRow}>
        <Icon name={icon} size={28} color={colors.accent} />
        <View style={styles.grow}>
          <Text>{title}</Text>
          <Text variant="small" tone="muted">
            {detail}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 16, paddingTop: 8, paddingBottom: 32 },
  grow: { flex: 1 },
  start: { alignSelf: 'flex-start' },
  ways: { gap: 10, paddingHorizontal: 16 },
  way: { borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface },
  wayRow: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, minHeight: 76 },
  card: { gap: 10, marginHorizontal: 16, padding: 16, borderRadius: 14, backgroundColor: colors.surface },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 6 },
  source: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 64,
    paddingLeft: 16,
    paddingRight: 4,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: TOUCH + 24,
    paddingHorizontal: 16,
  },
});

import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as actions from '@/actions';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Cover } from '@/components/Cover';
import { EmptyState } from '@/components/EmptyState';
import type { IconName } from '@/components/Icon';
import { IconButton } from '@/components/IconButton';
import { List } from '@/components/List';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Text } from '@/components/Text';
import type { Track } from '@/db/tracks';
import { library } from '@/services';
import { useLibrary } from '@/stores/libraryStore';
import { colors } from '@/theme/theme';
import { plural } from '@/utils/format';

type Group = {
  title: string;
  icon: IconName;
  explanation: string;
  matches: (track: Track) => boolean;
  /** What the button of a song does. */
  action: string;
  run: (ids: number[]) => void;
};

function forget(ids: number[]) {
  Alert.alert(
    `Forget ${plural(ids.length, 'song')}?`,
    'Places in playlists, likes and edits are lost, also if the files come back.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Forget', style: 'destructive', onPress: () => library.forgetMissing(ids) },
    ]
  );
}

const GROUPS: Group[] = [
  {
    title: 'Hidden',
    icon: 'visibility-off',
    explanation: 'Not listed in Songs, but still in your playlists.',
    matches: (track) => track.status === 'hidden',
    action: 'Show',
    run: actions.restore,
  },
  {
    title: 'Removed',
    icon: 'remove-circle-outline',
    explanation: 'Not listed anywhere. The files are still on the device, and scans leave them out.',
    matches: (track) => track.status === 'removed',
    action: 'Restore',
    run: actions.restore,
  },
  {
    title: 'Duplicates',
    icon: 'content-copy',
    explanation: 'Files with exactly the same content as a song that is already listed.',
    matches: (track) => track.status === 'active' && track.duplicateOf !== null,
    action: 'List too',
    run: (ids) => library.keepDuplicates(ids),
  },
  {
    title: 'Missing',
    icon: 'error-outline',
    explanation: 'The last scan did not find these files. They return by themselves when it finds them again.',
    matches: (track) => track.status === 'active' && track.duplicateOf === null && track.uri === null,
    action: 'Forget',
    run: forget,
  },
];

export default function HiddenScreen() {
  const { bottom } = useSafeAreaInsets();
  const tracks = useLibrary((state) => state.tracks);
  const all = [...tracks.values()];
  const counts = GROUPS.map((group) => all.filter(group.matches).length);
  const [chosen, setChosen] = useState(() => Math.max(0, counts.findIndex((count) => count > 0)));
  const group = GROUPS[chosen]!;
  const songs = all.filter(group.matches);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Hidden and removed" />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {GROUPS.map(({ title, icon }, i) => (
            <Chip
              key={title}
              icon={icon}
              label={`${title} ${counts[i]!.toLocaleString('en-US')}`}
              selected={i === chosen}
              onPress={() => setChosen(i)}
            />
          ))}
        </ScrollView>
      </View>
      <List
        data={songs}
        keyExtractor={(track) => String(track.id)}
        extraData={chosen}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Cover track={item} size={48} />
            <View style={styles.text}>
              <Text numberOfLines={1}>{item.title}</Text>
              <Text variant="small" tone="muted" numberOfLines={1} ellipsizeMode="middle">
                {item.folder}/{item.fileName}
              </Text>
            </View>
            {item.uri !== null && (
              <IconButton
                icon="delete-forever"
                label={`Delete the file of ${item.title}`}
                color={colors.muted}
                onPress={() => actions.deleteFiles([item.id])}
              />
            )}
            <Button label={group.action} kind="secondary" onPress={() => group.run([item.id])} />
          </View>
        )}
        ListHeaderComponent={
          songs.length > 0 ? (
            <View style={styles.header}>
              <Text variant="small" tone="muted" style={styles.text}>
                {group.explanation}
              </Text>
              {songs.length > 1 && (
                <Button
                  label={`${group.action} all`}
                  kind="secondary"
                  onPress={() => group.run(songs.map((track) => track.id))}
                />
              )}
            </View>
          ) : null
        }
        ListEmptyComponent={
          <EmptyState icon={group.icon} title="Nothing here" message={group.explanation} />
        }
        contentContainerStyle={{ paddingBottom: bottom + 16 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16 },
  text: { flex: 1 },
});

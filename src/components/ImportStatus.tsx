import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import type { ImportProgress } from '@/library/importer';
import { useLibrary } from '@/stores/libraryStore';
import { colors, TOUCH } from '@/theme/theme';
import { plural } from '@/utils/format';

import { Text } from './Text';

export function describeProgress(progress: ImportProgress): string {
  const count = (n: number) => n.toLocaleString('en-US');
  switch (progress.phase) {
    case 'copying':
      return `Copying file ${count(progress.done + 1)} of ${count(progress.total)}`;
    case 'listing':
      return `Looking through ${progress.sourceName}: ${plural(progress.found, 'song')}`;
    case 'reading':
      return `Reading tags: ${count(progress.done)} of ${count(progress.total)}`;
  }
}

export function ProgressBar({ progress }: { progress: ImportProgress }) {
  // While folders are listed, nobody knows how much is still to come.
  const share = progress.phase === 'listing' ? 0.03 : progress.done / Math.max(progress.total, 1);
  return (
    <View style={styles.track}>
      <View style={[styles.bar, { width: `${share * 100}%` }]} />
    </View>
  );
}

/** One line on the "Songs" tab while an import is running. */
export function ImportStatus() {
  const router = useRouter();
  const progress = useLibrary((state) => state.progress);
  if (!progress) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens the import"
      onPress={() => router.navigate('/import')}
      style={styles.status}>
      <Text variant="small" tone="muted" numberOfLines={1}>
        {describeProgress(progress)}
      </Text>
      <ProgressBar progress={progress} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  status: { minHeight: TOUCH, justifyContent: 'center', gap: 6, paddingHorizontal: 16 },
  track: { height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.line },
  bar: { height: 3, backgroundColor: colors.accent },
});

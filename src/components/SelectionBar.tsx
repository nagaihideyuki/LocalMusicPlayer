import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Selection } from '@/hooks/useSelection';
import { colors } from '@/theme/theme';

import { Icon, type IconName } from './Icon';
import { IconButton } from './IconButton';
import { Text } from './Text';

/** Takes the place of the screen's header while songs are selected. */
export function SelectionHeader({ selection, all }: { selection: Selection; all: readonly number[] }) {
  const { top } = useSafeAreaInsets();
  const { ids, set, clear } = selection;
  return (
    <View style={[styles.header, { paddingTop: top + 4 }]}>
      <IconButton icon="close" label="End selection" onPress={clear} />
      <Text variant="heading" accessibilityLiveRegion="polite" style={styles.count}>
        {ids.size.toLocaleString('en-US')} selected
      </Text>
      <IconButton
        icon="select-all"
        label="Select all"
        disabled={ids.size === all.length}
        onPress={() => set(all)}
      />
    </View>
  );
}

export type SelectionAction = {
  icon: IconName;
  label: string;
  run: (ids: number[]) => void;
};

/** What to do with the selected songs. Ends the selection. */
export function SelectionActions({
  selection,
  actions,
}: {
  selection: Selection;
  actions: SelectionAction[];
}) {
  return (
    <View style={styles.actions}>
      {actions.map(({ icon, label, run }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={label}
          android_ripple={{ color: colors.ripple }}
          onPress={() => {
            run([...selection.ids]);
            selection.clear();
          }}
          style={styles.action}>
          <Icon name={icon} size={24} />
          <Text variant="small" numberOfLines={1}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  count: { flex: 1, marginLeft: 8 },
  actions: { flexDirection: 'row', backgroundColor: colors.raised },
  action: { flex: 1, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 2 },
});

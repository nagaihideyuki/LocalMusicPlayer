import { Pressable, StyleSheet, View } from 'react-native';

import { colors } from '@/theme/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Props = {
  label: string;
  onPress: () => void;
  icon?: IconName;
  selected?: boolean;
  /** Read out instead of the label. */
  description?: string;
};

export function Chip({ label, onPress, icon, selected, description }: Props) {
  const tone = selected ? 'onAccent' : 'text';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={description ?? label}
      accessibilityState={{ selected }}
      onPress={onPress}
      // The chip looks slim but reacts to touches around it.
      hitSlop={{ top: 7, bottom: 7 }}>
      <View style={[styles.chip, selected && styles.selected]}>
        {icon && <Icon name={icon} size={16} color={colors[tone]} />}
        <Text variant="small" tone={tone} numberOfLines={1} style={styles.label}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 34,
    maxWidth: 220,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 17,
    backgroundColor: colors.raised,
  },
  selected: { backgroundColor: colors.accent },
  label: { flexShrink: 1, fontWeight: '600' },
});

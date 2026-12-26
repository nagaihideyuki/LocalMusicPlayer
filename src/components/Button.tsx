import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, TOUCH } from '@/theme/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Props = {
  label: string;
  onPress: () => void;
  icon?: IconName;
  kind?: 'primary' | 'secondary';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, icon, kind = 'primary', disabled = false, style }: Props) {
  const tone = kind === 'primary' ? 'onAccent' : 'text';
  return (
    // The ripple ignores rounded corners, so the clipping has to happen one level up.
    <View style={[styles.shape, styles[kind], disabled && styles.disabled, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        android_ripple={{ color: colors.ripple }}
        disabled={disabled}
        onPress={onPress}
        style={styles.button}>
        {icon && <Icon name={icon} size={20} color={colors[tone]} />}
        <Text variant="label" tone={tone} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  shape: { borderRadius: TOUCH / 2, overflow: 'hidden' },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.raised },
  disabled: { opacity: 0.4 },
  button: {
    minHeight: TOUCH,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});

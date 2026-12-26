import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { colors, TOUCH } from '@/theme/theme';

import { Icon, type IconName } from './Icon';

type Props = {
  icon: IconName;
  /** Read out by screen readers. */
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  disabled?: boolean;
  /** For buttons that switch something on and off. */
  selected?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function IconButton({
  icon,
  label,
  onPress,
  size = 24,
  color = colors.text,
  disabled = false,
  selected,
  style,
}: Props) {
  const target = Math.max(TOUCH, size + 16);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      android_ripple={{ color: colors.ripple, borderless: true, radius: target / 2 }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, { width: target, height: target }, disabled && styles.disabled, style]}>
      <Icon name={icon} size={size} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
});

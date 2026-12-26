import { StyleSheet, Text as NativeText, type TextProps } from 'react-native';

import { colors } from '@/theme/theme';

type Props = TextProps & {
  variant?: keyof typeof variants;
  tone?: 'text' | 'muted' | 'accent' | 'onAccent' | 'danger';
};

export function Text({ variant = 'body', tone = 'text', style, ...props }: Props) {
  return <NativeText {...props} style={[variants[variant], { color: colors[tone] }, style]} />;
}

const variants = StyleSheet.create({
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.4 },
  heading: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 22 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  small: { fontSize: 13, lineHeight: 18 },
});

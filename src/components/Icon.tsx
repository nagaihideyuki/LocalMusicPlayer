import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';

import { colors } from '@/theme/theme';

export type IconName = ComponentProps<typeof MaterialIcons>['name'];

/** Load before the first screen, or icons pop in late. */
export const iconFont = MaterialIcons.font;

export function Icon({
  name,
  size = 24,
  color = colors.text,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return <MaterialIcons name={name} size={size} color={color} />;
}

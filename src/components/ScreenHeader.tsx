import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TOUCH } from '@/theme/theme';

import { IconButton } from './IconButton';
import { Text } from './Text';

type Props = {
  title: string;
  detail?: string;
  /** Tabs have no way back. */
  back?: 'back' | 'close' | 'none';
  onBack?: () => void;
  /** Buttons on the right. */
  children?: ReactNode;
};

export function ScreenHeader({ title, detail, back = 'back', onBack, children }: Props) {
  const router = useRouter();
  const { top } = useSafeAreaInsets();
  return (
    // As high without buttons as with them, so nothing below moves when a selection starts.
    <View style={[styles.header, { paddingTop: top + 4, minHeight: top + 4 + TOUCH }]}>
      {back !== 'none' && (
        <IconButton
          icon={back === 'back' ? 'arrow-back' : 'close'}
          label={back === 'back' ? 'Back' : 'Close'}
          onPress={onBack ?? router.back}
        />
      )}
      <View style={[styles.title, back === 'none' && styles.tabTitle]}>
        <Text variant={back === 'none' ? 'title' : 'heading'} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        {detail && (
          <Text variant="small" tone="muted" numberOfLines={1}>
            {detail}
          </Text>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  title: { flex: 1, marginHorizontal: 8 },
  tabTitle: { marginLeft: 12 },
});

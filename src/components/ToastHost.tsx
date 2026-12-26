import { useSegments } from 'expo-router';
import { useEffect } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hideToast, useToast } from '@/stores/toastStore';
import { colors, TOUCH } from '@/theme/theme';

import { Text } from './Text';

const SHOWN_FOR = 4000;
/** Mini player and tab bar. */
const BARS = 132;
/** Screens with buttons at the bottom show the message at the top, below their header. */
const AT_TOP: readonly (string | undefined)[] = ['player', 'lyrics', 'add-songs'];

export function ToastHost() {
  const toast = useToast((state) => state.toast);
  const [screen] = useSegments();
  const isAtTop = AT_TOP.includes(screen);
  const { top, bottom } = useSafeAreaInsets();

  useEffect(() => {
    if (!toast) return;
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(toast.message);
    const timer = setTimeout(() => hideToast(toast.id), SHOWN_FOR);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  const { id, message, action } = toast;
  const place = isAtTop ? { top: top + 60 } : { bottom: bottom + (screen === '(tabs)' ? BARS : 24) };
  return (
    <View key={isAtTop ? 'top' : 'bottom'} pointerEvents="box-none" style={[styles.place, place]}>
      <Animated.View
        key={id}
        entering={(isAtTop ? FadeInUp : FadeInDown).duration(180)}
        exiting={FadeOut.duration(150)}
        accessibilityLiveRegion="polite"
        style={styles.toast}>
        <Text variant="small" style={styles.message}>
          {message}
        </Text>
        {action && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              hideToast(id);
              action.onPress();
            }}
            style={styles.action}>
            <Text variant="label" tone="accent">
              {action.label}
            </Text>
          </Pressable>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  toast: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: colors.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    elevation: 6,
  },
  message: { flex: 1, paddingHorizontal: 16, paddingVertical: 14 },
  action: { minHeight: TOUCH, paddingHorizontal: 16, justifyContent: 'center' },
});

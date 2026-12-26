import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, TOUCH } from '@/theme/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type SheetProps = {
  isOpen: boolean;
  onClose: () => void;
  header?: ReactNode;
  children: ReactNode;
};

/** Closes the sheet and then does what was chosen. */
const Choose = createContext<(action: () => void) => void>((action) => action());

/**
 * Moves the panel without touching its layout. Android makes the window of a dialog larger right after
 * it has opened, and an `entering` animation would leave the panel at the bottom of the smaller one.
 */
const SLIDE_UP = {
  animationName: { from: { transform: [{ translateY: '100%' }] }, to: { transform: [{ translateY: 0 }] } },
  animationDuration: '220ms',
  animationTimingFunction: 'ease-out',
} as const;

/** Panel with choices that slides up from the bottom. Every choice closes it. */
export function Sheet({ isOpen, onClose, header, children }: SheetProps) {
  const { bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const chosen = useRef<(() => void) | null>(null);

  // The keyboard would come back when the sheet closes, and cover the message about what was done.
  useEffect(() => {
    if (isOpen) Keyboard.dismiss();
  }, [isOpen]);

  const run = () => {
    const action = chosen.current;
    chosen.current = null;
    action?.();
  };
  const choose = (action: () => void) => {
    chosen.current = action;
    onClose();
    // iOS cannot open the next dialog before this one is gone.
    if (Platform.OS !== 'ios') run();
  };

  return (
    <Modal
      visible={isOpen}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onDismiss={run}>
      <Pressable accessibilityLabel="Close menu" onPress={onClose} style={styles.scrim} />
      <Animated.View
        accessibilityViewIsModal
        style={[styles.panel, SLIDE_UP, { maxHeight: height * 0.8, paddingBottom: bottom + 8 }]}>
        {header}
        <ScrollView bounces={false} keyboardShouldPersistTaps="handled">
          <Choose value={choose}>{children}</Choose>
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

/** Opens and closes a sheet about something, which stays the same while the sheet fades away. */
export function useSheet<T>() {
  const [state, setState] = useState<{ isOpen: boolean; about?: T }>({ isOpen: false });
  return {
    ...state,
    open: (about: T) => setState({ isOpen: true, about }),
    onClose: () => setState((before) => ({ ...before, isOpen: false })),
  };
}

type RowProps = {
  icon: IconName;
  label: string;
  onPress: () => void;
  detail?: string;
  selected?: boolean;
  danger?: boolean;
};

export function SheetRow({ icon, label, onPress, detail, selected, danger = false }: RowProps) {
  const choose = useContext(Choose);
  const tone = danger ? 'danger' : selected ? 'accent' : 'text';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityState={{ selected }}
      android_ripple={{ color: colors.ripple }}
      onPress={() => choose(onPress)}
      style={styles.row}>
      <Icon name={icon} size={24} color={danger || selected ? colors[tone] : colors.muted} />
      <Text tone={tone} numberOfLines={1} style={styles.label}>
        {label}
      </Text>
      {detail && (
        <Text variant="small" tone={selected ? 'accent' : 'muted'} numberOfLines={1} style={styles.detail}>
          {detail}
        </Text>
      )}
    </Pressable>
  );
}

export function SheetTitle({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.title}>
      <Text variant="heading" numberOfLines={1}>
        {title}
      </Text>
      {detail && (
        <Text variant="small" tone="muted" numberOfLines={2}>
          {detail}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim },
  panel: {
    position: 'absolute',
    bottom: 0,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingTop: 8,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  row: {
    minHeight: TOUCH + 4,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  label: { flexGrow: 1, flexShrink: 1 },
  // Gives way first, but keeps enough room for a number of songs.
  detail: { flexShrink: 1000, minWidth: 76, textAlign: 'right' },
  title: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, gap: 2 },
});

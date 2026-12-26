import { useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';

import { colors, TOUCH } from '@/theme/theme';

import { Button } from './Button';
import { Text } from './Text';

type Props = {
  title: string;
  confirmLabel: string;
  initialValue?: string;
  onSubmit: (text: string) => void;
  onClose: () => void;
};

/** Asks for a name. Sits in the upper half, where no keyboard can cover it. Render it to open it. */
export function PromptDialog({ title, confirmLabel, initialValue = '', onSubmit, onClose }: Props) {
  const [text, setText] = useState(initialValue);
  const input = useRef<TextInputInstance>(null);
  const submit = () => {
    if (text.trim() === '') return;
    onClose();
    onSubmit(text.trim());
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      // Android ignores a focus request until the window is really there.
      onShow={() => {
        setTimeout(() => input.current?.focus(), 100);
      }}>
      <Pressable accessibilityLabel="Cancel" onPress={onClose} style={styles.scrim} />
      <View pointerEvents="box-none" style={styles.place}>
        <View accessibilityViewIsModal style={styles.dialog}>
          <Text variant="heading">{title}</Text>
          <TextInput
            ref={input}
            accessibilityLabel="Name"
            value={text}
            onChangeText={setText}
            onSubmitEditing={submit}
            maxLength={100}
            returnKeyType="done"
            selectTextOnFocus
            selectionColor={colors.accent}
            style={styles.input}
          />
          <View style={styles.buttons}>
            <Button label="Cancel" kind="secondary" onPress={onClose} />
            <Button label={confirmLabel} disabled={text.trim() === ''} onPress={submit} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  place: { flex: 1, paddingTop: '32%', paddingHorizontal: 24, alignItems: 'center' },
  dialog: {
    width: '100%',
    maxWidth: 420,
    padding: 24,
    gap: 16,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  input: {
    minHeight: TOUCH,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.raised,
    color: colors.text,
    fontSize: 16,
  },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
});

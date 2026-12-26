import { StyleSheet, TextInput, View } from 'react-native';

import { colors, TOUCH } from '@/theme/theme';

import { Icon } from './Icon';
import { IconButton } from './IconButton';

type Props = { value: string; onChange: (text: string) => void; placeholder: string };

export function SearchField({ value, onChange, placeholder }: Props) {
  return (
    <View style={styles.field}>
      <Icon name="search" size={22} color={colors.muted} />
      <TextInput
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={styles.input}
      />
      {value !== '' && (
        <IconButton icon="close" label="Clear search" size={20} onPress={() => onChange('')} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    marginHorizontal: 16,
    paddingLeft: 14,
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: TOUCH / 2,
    backgroundColor: colors.surface,
  },
  input: { flex: 1, paddingHorizontal: 10, paddingVertical: 8, color: colors.text, fontSize: 16 },
});

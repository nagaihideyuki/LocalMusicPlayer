import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme/theme';

import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Props = {
  icon: IconName;
  title: string;
  message: string;
  action?: { label: string; onPress: () => void };
};

export function EmptyState({ icon, title, message, action }: Props) {
  return (
    <View style={styles.box}>
      <Icon name={icon} size={40} color={colors.muted} />
      <Text variant="heading" style={styles.text}>
        {title}
      </Text>
      <Text tone="muted" style={styles.text}>
        {message}
      </Text>
      {action && <Button label={action.label} onPress={action.onPress} style={styles.action} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', paddingHorizontal: 40, paddingVertical: 56, gap: 8 },
  text: { textAlign: 'center' },
  action: { marginTop: 16 },
});

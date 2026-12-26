import { FlashList, type FlashListProps, type FlashListRef } from '@shopify/flash-list';
import { useState, type Ref } from 'react';

type Props<T> = Omit<FlashListProps<T>, 'maintainVisibleContentPosition' | 'onScroll'> & {
  ref?: Ref<FlashListRef<T>>;
};

/**
 * A list for thousands of rows.
 *
 * When an import adds songs above the visible ones, those stay where they are, so nothing jumps under
 * the finger. At the very top the same would push the new songs and the header out of sight, so there
 * the list simply stays at the top.
 */
export function List<T>(props: Props<T>) {
  const [isAtTop, setIsAtTop] = useState(true);
  return (
    <FlashList
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      {...props}
      maintainVisibleContentPosition={{ disabled: isAtTop }}
      onScroll={(event) => setIsAtTop(event.nativeEvent.contentOffset.y <= 0)}
    />
  );
}

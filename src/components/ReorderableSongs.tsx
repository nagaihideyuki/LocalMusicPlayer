import * as Haptics from 'expo-haptics';
import { memo, useMemo, useReducer, useRef, type ReactElement } from 'react';
import { Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, type PanGesture } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import ReorderableList, { useReorderableDrag } from 'react-native-reorderable-list';
import { scheduleOnRN } from 'react-native-worklets';

import type { Track } from '@/db/tracks';
import { colors, TOUCH } from '@/theme/theme';

import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { Sheet, SheetRow, SheetTitle, useSheet } from './Sheet';
import { Text } from './Text';
import { TrackSummary } from './TrackRow';

export type ReorderableSong = {
  key: string;
  track: Track;
  /** Heading above this song. */
  heading?: string;
};

type Props = {
  songs: ReorderableSong[];
  /** Has to update `songs` at once, or the row jumps back for a moment. */
  onMove: (from: number, to: number) => void;
  onPress?: (index: number) => void;
  onRemove?: (index: number) => void;
  header?: ReactElement;
  footer?: ReactElement;
};

/**
 * Watches out for drags that begin after the finger is gone.
 *
 * A drag is started from the JavaScript thread. If that is busy, a quick tap on the handle is over
 * before the drag begins, and the list would wait forever for a finger to lift. A new list does not.
 */
function useLateDragGuard() {
  const [list, renew] = useReducer((count: number) => count + 1, 0);
  const isTouched = useSharedValue(false);
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .onTouchesDown(() => {
          'worklet';
          isTouched.set(true);
        })
        .onTouchesUp(() => {
          'worklet';
          isTouched.set(false);
        })
        .onTouchesCancelled(() => {
          'worklet';
          isTouched.set(false);
        }),
    [isTouched]
  );
  const onDragStart = () => {
    'worklet';
    if (!isTouched.get()) scheduleOnRN(renew);
  };
  // The list works with gesture handler 2's gestures, but its types pick up version 3's.
  return { list, panGesture: panGesture as unknown as PanGesture, onDragStart };
}

/**
 * Songs that can be dragged by the handle on their right.
 *
 * Tapping the handle offers the same as a menu, for long ways and for everyone who cannot drag.
 */
export function ReorderableSongs({ songs, onMove, onPress, onRemove, header, footer }: Props) {
  const { about: chosen, isOpen, open, onClose } = useSheet<string>();
  const index = songs.findIndex((song) => song.key === chosen);
  const last = songs.length - 1;
  const { list, panGesture, onDragStart } = useLateDragGuard();

  return (
    <>
      <ReorderableList
        key={list}
        panGesture={panGesture}
        onDragStart={onDragStart}
        data={songs}
        keyExtractor={(song) => song.key}
        onReorder={({ from, to }) => onMove(from, to)}
        renderItem={({ item, index: at }) => (
          <Row
            song={item}
            index={at}
            isLast={at === last}
            onMove={onMove}
            onPress={onPress}
            onRemove={onRemove}
            onHandlePress={open}
          />
        )}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        contentContainerStyle={styles.list}
      />
      <Sheet
        isOpen={isOpen && index !== -1}
        onClose={onClose}
        header={<SheetTitle title={songs[index]?.track.title ?? ''} />}>
        {index > 0 && (
          <>
            <SheetRow
              icon="vertical-align-top"
              label="Move to the top"
              onPress={() => onMove(index, 0)}
            />
            <SheetRow icon="arrow-upward" label="Move up" onPress={() => onMove(index, index - 1)} />
          </>
        )}
        {index < last && (
          <>
            <SheetRow
              icon="arrow-downward"
              label="Move down"
              onPress={() => onMove(index, index + 1)}
            />
            <SheetRow
              icon="vertical-align-bottom"
              label="Move to the bottom"
              onPress={() => onMove(index, last)}
            />
          </>
        )}
      </Sheet>
    </>
  );
}

type RowProps = {
  song: ReorderableSong;
  index: number;
  isLast: boolean;
  onMove: Props['onMove'];
  onPress: Props['onPress'];
  onRemove: Props['onRemove'];
  onHandlePress: (key: string) => void;
};

const Row = memo(function Row({
  song,
  index,
  isLast,
  onMove,
  onPress,
  onRemove,
  onHandlePress,
}: RowProps) {
  const drag = useReorderableDrag();
  const pressedAt = useRef(0);
  const { track } = song;
  const onAccessibilityAction = ({ nativeEvent }: AccessibilityActionEvent) => {
    if (nativeEvent.actionName === 'up' && index > 0) onMove(index, index - 1);
    if (nativeEvent.actionName === 'down' && !isLast) onMove(index, index + 1);
  };

  return (
    <View style={styles.item}>
      {song.heading && (
        <Text variant="label" tone="muted" accessibilityRole="header" style={styles.heading}>
          {song.heading}
        </Text>
      )}
      <View style={styles.row}>
        {onRemove && (
          <IconButton
            icon="remove-circle-outline"
            label={`Remove ${track.title}`}
            color={colors.muted}
            onPress={() => onRemove(index)}
          />
        )}
        <Pressable
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={track.title}
          accessibilityActions={[
            { name: 'up', label: 'Move up' },
            { name: 'down', label: 'Move down' },
          ]}
          onAccessibilityAction={onAccessibilityAction}
          android_ripple={onPress && { color: colors.ripple }}
          onPress={onPress && (() => onPress(index))}
          style={[styles.main, !onRemove && styles.wide]}>
          <TrackSummary track={track} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Move ${track.title}`}
          accessibilityHint="Drag to move, or tap for more ways"
          onPressIn={({ nativeEvent }) => {
            pressedAt.current = nativeEvent.pageY;
            Haptics.selectionAsync().catch(() => {});
            drag();
          }}
          onPress={({ nativeEvent }) => {
            const wasDragged = Math.abs(nativeEvent.pageY - pressedAt.current) > 8;
            if (!wasDragged) onHandlePress(song.key);
          }}
          style={styles.handle}>
          <Icon name="drag-handle" color={colors.muted} />
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  list: { paddingBottom: 24 },
  item: { backgroundColor: colors.background },
  heading: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  main: {
    flex: 1,
    minHeight: 64,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  wide: { paddingLeft: 16 },
  handle: { width: TOUCH + 8, height: 64, alignItems: 'center', justifyContent: 'center' },
});

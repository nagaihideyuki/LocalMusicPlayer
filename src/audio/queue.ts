/**
 * The play queue as plain data.
 *
 * Every function returns a new state and never touches the player, so the rules for shuffle, repeat
 * and removal can be tested without a device.
 */

export type RepeatMode = 'off' | 'all' | 'one';

export type QueueContext = {
  kind: 'library' | 'playlist';
  title: string;
  playlistId?: number;
};

/** One slot in the queue. A track can sit in several slots, so a slot has an id of its own. */
export type QueueEntry = {
  readonly id: number;
  readonly trackId: number;
  /** `context` came with the list that was played, `user` was added by "Play next" or "Add to queue". */
  readonly origin: 'context' | 'user';
};

export type QueueState = {
  /** All slots in play order, including those already played. */
  readonly entries: readonly QueueEntry[];
  /** Position of the current slot, or -1 when the queue is empty. */
  readonly index: number;
  readonly shuffle: boolean;
  readonly repeat: RepeatMode;
  /** Ids of the context slots in the order of the list they came from. Used to undo a shuffle. */
  readonly sourceOrder: readonly number[];
  readonly context: QueueContext | null;
  readonly nextId: number;
};

export type Random = () => number;

export const EMPTY_QUEUE: QueueState = {
  entries: [],
  index: -1,
  shuffle: false,
  repeat: 'off',
  sourceOrder: [],
  context: null,
  nextId: 1,
};

export function currentEntry(queue: QueueState): QueueEntry | undefined {
  return queue.entries[queue.index];
}

function shuffled<T>(items: readonly T[], random: Random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function makeEntries(
  queue: QueueState,
  trackIds: readonly number[],
  origin: QueueEntry['origin']
): { entries: QueueEntry[]; nextId: number } {
  return {
    entries: trackIds.map((trackId, i) => ({ id: queue.nextId + i, trackId, origin })),
    nextId: queue.nextId + trackIds.length,
  };
}

const idsOfContext = (entries: readonly QueueEntry[]) =>
  entries.filter((entry) => entry.origin === 'context').map((entry) => entry.id);

/**
 * Starts playing a list.
 *
 * Tracks the user queued by hand and has not heard yet stay next in line. Without `startIndex` a
 * shuffled queue starts at a random track.
 */
export function startQueue(
  queue: QueueState,
  options: {
    trackIds: readonly number[];
    startIndex?: number;
    context: QueueContext;
    shuffle?: boolean;
    random?: Random;
  }
): QueueState {
  const { trackIds, startIndex, context, random = Math.random } = options;
  const shuffle = options.shuffle ?? queue.shuffle;
  const { entries, nextId } = makeEntries(queue, trackIds, 'context');
  if (entries.length === 0) {
    return { ...EMPTY_QUEUE, shuffle, repeat: queue.repeat, nextId };
  }

  const start = Math.min(Math.max(startIndex ?? 0, 0), entries.length - 1);
  let order = entries;
  let index = start;
  if (shuffle) {
    const first = startIndex === undefined ? undefined : entries[start]!;
    const rest = shuffled(first ? entries.filter((entry) => entry !== first) : entries, random);
    order = first ? [first, ...rest] : rest;
    index = 0;
  }

  const queuedByHand = queue.entries.slice(queue.index + 1).filter((e) => e.origin === 'user');
  return {
    entries: [...order.slice(0, index + 1), ...queuedByHand, ...order.slice(index + 1)],
    index,
    shuffle,
    repeat: queue.repeat,
    sourceOrder: entries.map((entry) => entry.id),
    context,
    nextId,
  };
}

/**
 * Moves to the following track.
 *
 * `ended` means the track played to its end, which replays it under repeat one. `skip` means the user
 * asked for the next track, which always moves on. `stopped` is set when there is nothing left.
 */
export function advance(
  queue: QueueState,
  cause: 'ended' | 'skip'
): { queue: QueueState; stopped: boolean } {
  if (queue.entries.length === 0) return { queue, stopped: true };
  if (cause === 'ended' && queue.repeat === 'one') return { queue, stopped: false };
  if (queue.index < queue.entries.length - 1) {
    return { queue: { ...queue, index: queue.index + 1 }, stopped: false };
  }
  if (queue.repeat === 'off') return { queue, stopped: true };

  // Starting over. Tracks queued by hand were a one-time request, so they do not come round again.
  const contextOnly = queue.entries.filter((entry) => entry.origin === 'context');
  const entries = contextOnly.length > 0 ? contextOnly : queue.entries;
  return { queue: { ...queue, entries, index: 0 }, stopped: false };
}

/** Moves to the preceding track. At the first track it wraps under repeat, otherwise it stays. */
export function retreat(queue: QueueState): QueueState {
  if (queue.index > 0) return { ...queue, index: queue.index - 1 };
  if (queue.repeat !== 'off' && queue.entries.length > 0) {
    return { ...queue, index: queue.entries.length - 1 };
  }
  return queue;
}

/**
 * Plays a slot out of turn.
 *
 * Tracks queued by hand that are passed over on the way to a track of the list stay next in line.
 */
export function jumpTo(queue: QueueState, entryId: number): QueueState {
  const at = queue.entries.findIndex((entry) => entry.id === entryId);
  const target = queue.entries[at];
  if (!target) return queue;
  const passed = queue.entries.slice(queue.index + 1, at);
  const waiting = target.origin === 'context' ? passed.filter((e) => e.origin === 'user') : [];
  if (waiting.length === 0) return { ...queue, index: at };
  return {
    ...queue,
    entries: [
      ...queue.entries.slice(0, queue.index + 1),
      ...passed.filter((entry) => entry.origin === 'context'),
      target,
      ...waiting,
      ...queue.entries.slice(at + 1),
    ],
    index: at - waiting.length,
  };
}

/** Where the hand-queued tracks that follow the current one end. */
function endOfUserBlock(queue: QueueState): number {
  let end = queue.index + 1;
  while (queue.entries[end]?.origin === 'user') end++;
  return end;
}

function insertAt(queue: QueueState, position: number, trackIds: readonly number[]): QueueState {
  const { entries, nextId } = makeEntries(queue, trackIds, 'user');
  if (entries.length === 0) return queue;
  return {
    ...queue,
    entries: [...queue.entries.slice(0, position), ...entries, ...queue.entries.slice(position)],
    index: queue.index === -1 ? 0 : queue.index,
    nextId,
  };
}

/** "Play next": straight after the current track. */
export function playNext(queue: QueueState, trackIds: readonly number[]): QueueState {
  return insertAt(queue, queue.index + 1, trackIds);
}

/** "Add to queue": behind tracks already queued by hand, ahead of the rest of the list. */
export function addToQueue(queue: QueueState, trackIds: readonly number[]): QueueState {
  return insertAt(queue, endOfUserBlock(queue), trackIds);
}

/**
 * Drops every slot that matches.
 *
 * If the current slot goes, the next surviving one takes over. `stopped` is set when the queue ended
 * with the removed track and there is nothing to move on to.
 */
export function removeEntries(
  queue: QueueState,
  matches: (entry: QueueEntry) => boolean
): { queue: QueueState; removedCurrent: boolean; stopped: boolean } {
  const entries = queue.entries.filter((entry) => !matches(entry));
  if (entries.length === queue.entries.length) {
    return { queue, removedCurrent: false, stopped: false };
  }

  const current = currentEntry(queue);
  const removedCurrent = current !== undefined && matches(current);
  const keptBefore = queue.entries.slice(0, queue.index).filter((entry) => !matches(entry)).length;

  let index = keptBefore;
  let stopped = false;
  if (entries.length === 0) {
    index = -1;
    stopped = true;
  } else if (index >= entries.length) {
    stopped = queue.repeat === 'off';
    index = stopped ? entries.length - 1 : 0;
  }

  const kept = new Set(entries.map((entry) => entry.id));
  return {
    queue: {
      ...queue,
      entries,
      index,
      sourceOrder: queue.sourceOrder.filter((id) => kept.has(id)),
      context: entries.length === 0 ? null : queue.context,
    },
    removedCurrent,
    stopped,
  };
}

/** Points all slots of one track to another, for when two entries turn out to be the same song. */
export function replaceTrack(queue: QueueState, from: number, to: number): QueueState {
  if (!queue.entries.some((entry) => entry.trackId === from)) return queue;
  return {
    ...queue,
    entries: queue.entries.map((entry) =>
      entry.trackId === from ? { ...entry, trackId: to } : entry
    ),
  };
}

/**
 * Moves a slot. The current track keeps playing wherever it ends up.
 *
 * A slot joins the tracks it is put between: a queued track that is dragged into the list becomes
 * part of the list, and the other way round. So what was queued by hand stays in one piece.
 */
export function moveEntry(queue: QueueState, from: number, to: number): QueueState {
  const moved = queue.entries[from];
  if (!moved || from === to || to < 0 || to >= queue.entries.length) return queue;

  const entries = [...queue.entries];
  entries.splice(from, 1);
  entries.splice(to, 0, moved);
  const currentId = currentEntry(queue)?.id;
  const index = entries.findIndex((entry) => entry.id === currentId);

  let { sourceOrder } = queue;
  if (to > index) {
    const above = to - 1 > index ? entries[to - 1] : undefined;
    const below = entries[to + 1];
    if (above?.origin === 'context' && below?.origin !== 'user' && moved.origin === 'user') {
      entries[to] = { ...moved, origin: 'context' };
      const place = sourceOrder.indexOf(above.id) + 1;
      sourceOrder = [...sourceOrder.slice(0, place), moved.id, ...sourceOrder.slice(place)];
    }
    if (below?.origin === 'user' && above?.origin !== 'context' && moved.origin === 'context') {
      entries[to] = { ...moved, origin: 'user' };
      sourceOrder = sourceOrder.filter((id) => id !== moved.id);
    }
  }
  return {
    ...queue,
    entries,
    index,
    // Without shuffle the play order is the list order, so a manual move has to survive a later
    // shuffle on and off.
    sourceOrder: queue.shuffle ? sourceOrder : idsOfContext(entries),
  };
}

export function clearUpcoming(queue: QueueState): QueueState {
  const entries = queue.entries.slice(0, queue.index + 1);
  const kept = new Set(entries.map((entry) => entry.id));
  return { ...queue, entries, sourceOrder: queue.sourceOrder.filter((id) => kept.has(id)) };
}

/**
 * Turns shuffle on or off without interrupting the current track.
 *
 * On: the whole list is reshuffled behind the current track, including tracks already played, so
 * that turning it on near the end of a list still offers the full list. Off: the list order returns
 * and playback continues from where the current track sits in it.
 */
export function setShuffle(
  queue: QueueState,
  shuffle: boolean,
  random: Random = Math.random
): QueueState {
  if (queue.shuffle === shuffle) return queue;
  const current = currentEntry(queue);
  if (!current) return { ...queue, shuffle };

  const queuedByHand = queue.entries.slice(queue.index + 1).filter((e) => e.origin === 'user');

  if (shuffle) {
    const rest = queue.entries.filter((entry) => entry !== current && entry.origin === 'context');
    return {
      ...queue,
      shuffle,
      entries: [current, ...queuedByHand, ...shuffled(rest, random)],
      index: 0,
    };
  }

  const byId = new Map(queue.entries.map((entry) => [entry.id, entry]));
  const list = queue.sourceOrder.flatMap((id) => byId.get(id) ?? []);
  // A hand-queued track has no place in the list. It continues after the last list track played.
  const anchor =
    current.origin === 'context'
      ? current
      : queue.entries
          .slice(0, queue.index)
          .filter((entry) => entry.origin === 'context')
          .at(-1);
  const resumeAt = anchor ? list.indexOf(anchor) + 1 : 0;
  const before = list.slice(0, resumeAt);
  const playing = current.origin === 'user' ? [current] : [];
  return {
    ...queue,
    shuffle,
    entries: [...before, ...playing, ...queuedByHand, ...list.slice(resumeAt)],
    index: before.length + playing.length - 1,
  };
}

export function setRepeat(queue: QueueState, repeat: RepeatMode): QueueState {
  return { ...queue, repeat };
}

/** The slots that will follow if the user keeps skipping, wrapping round when repeat allows it. */
export function upcomingEntries(queue: QueueState, count: number): QueueEntry[] {
  const result: QueueEntry[] = [];
  let cursor = queue;
  while (result.length < count) {
    const step = advance(cursor, 'skip');
    if (step.stopped) break;
    cursor = step.queue;
    result.push(currentEntry(cursor)!);
  }
  return result;
}

/** The nearest slots before the current one that match, oldest first. Does not wrap. */
export function previousEntries(
  queue: QueueState,
  count: number,
  matches: (entry: QueueEntry) => boolean = () => true
): QueueEntry[] {
  const result: QueueEntry[] = [];
  for (let i = queue.index - 1; i >= 0 && result.length < count; i--) {
    const entry = queue.entries[i]!;
    if (matches(entry)) result.push(entry);
  }
  return result.reverse();
}

type SavedQueue = {
  v: 1;
  e: [id: number, trackId: number, user: 0 | 1][];
  s: number[];
  shuffle: boolean;
  repeat: RepeatMode;
  context: QueueContext | null;
};

export function serializeQueue(queue: QueueState): string {
  const saved: SavedQueue = {
    v: 1,
    e: queue.entries.map((entry) => [entry.id, entry.trackId, entry.origin === 'user' ? 1 : 0]),
    s: [...queue.sourceOrder],
    shuffle: queue.shuffle,
    repeat: queue.repeat,
    context: queue.context,
  };
  return JSON.stringify(saved);
}

/** Rebuilds a saved queue, leaving out tracks that no longer exist. */
export function restoreQueue(
  json: string,
  currentEntryId: number | null,
  trackExists: (trackId: number) => boolean
): QueueState {
  let saved: SavedQueue;
  try {
    saved = JSON.parse(json) as SavedQueue;
    if (saved.v !== 1 || !Array.isArray(saved.e) || !Array.isArray(saved.s)) return EMPTY_QUEUE;
  } catch {
    return EMPTY_QUEUE;
  }

  const entries = saved.e.map(
    ([id, trackId, user]): QueueEntry => ({ id, trackId, origin: user ? 'user' : 'context' })
  );
  const full: QueueState = {
    entries,
    index: Math.max(
      0,
      entries.findIndex((entry) => entry.id === currentEntryId)
    ),
    shuffle: saved.shuffle === true,
    repeat: saved.repeat === 'all' || saved.repeat === 'one' ? saved.repeat : 'off',
    sourceOrder: saved.s,
    context: saved.context ?? null,
    nextId: entries.reduce((max, entry) => Math.max(max, entry.id), 0) + 1,
  };
  if (entries.length === 0) return { ...full, index: -1, sourceOrder: [], context: null };
  return removeEntries(full, (entry) => !trackExists(entry.trackId)).queue;
}

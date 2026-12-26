import * as fc from 'fast-check';

import {
  addToQueue,
  advance,
  clearUpcoming,
  currentEntry,
  EMPTY_QUEUE,
  jumpTo,
  moveEntry,
  playNext,
  previousEntries,
  removeEntries,
  replaceTrack,
  restoreQueue,
  retreat,
  serializeQueue,
  setRepeat,
  setShuffle,
  startQueue,
  upcomingEntries,
  type QueueContext,
  type QueueState,
} from '@/audio/queue';

import { SEED, seededRandom } from '../support/random';

const LIBRARY: QueueContext = { kind: 'library', title: 'All songs' };

const start = (trackIds: number[], startIndex?: number, base: QueueState = EMPTY_QUEUE) =>
  startQueue(base, { trackIds, startIndex, context: LIBRARY, random: seededRandom(1) });

const tracks = (queue: QueueState) => queue.entries.map((entry) => entry.trackId);
const playing = (queue: QueueState) => currentEntry(queue)?.trackId;
const upNext = (queue: QueueState) => tracks(queue).slice(queue.index + 1);
const entryOf = (queue: QueueState, trackId: number) =>
  queue.entries.find((entry) => entry.trackId === trackId)!;

/** Skips until the queue stops and returns what was heard, starting with the current track. */
function playThrough(queue: QueueState, limit = 1000): number[] {
  const heard = [playing(queue)!];
  let step = advance(queue, 'ended');
  while (!step.stopped && heard.length < limit) {
    heard.push(playing(step.queue)!);
    step = advance(step.queue, 'ended');
  }
  return heard;
}

describe('playing a list', () => {
  test('starts at the chosen track and stops after the last one', () => {
    expect(playThrough(start([1, 2, 3, 4], 1))).toEqual([2, 3, 4]);
  });

  test('an empty list gives an empty queue and stops', () => {
    const queue = start([]);
    expect(queue.index).toBe(-1);
    expect(advance(queue, 'skip').stopped).toBe(true);
    expect(retreat(queue)).toBe(queue);
  });

  test('a start position outside the list is clamped', () => {
    expect(playing(start([1, 2, 3], 99))).toBe(3);
    expect(playing(start([1, 2, 3], -5))).toBe(1);
  });

  test('the same track can sit in the queue twice', () => {
    const queue = playNext(start([1, 2]), [1]);
    expect(tracks(queue)).toEqual([1, 1, 2]);
    const second = queue.entries[1]!;
    expect(tracks(removeEntries(queue, (entry) => entry.id === second.id).queue)).toEqual([1, 2]);
  });
});

describe('repeat', () => {
  test('off: the last track ends playback and stays current', () => {
    const queue = start([1, 2], 1);
    expect(advance(queue, 'ended')).toEqual({ queue, stopped: true });
    expect(advance(queue, 'skip').stopped).toBe(true);
  });

  test('all: wraps in both directions', () => {
    const queue = setRepeat(start([1, 2, 3], 2), 'all');
    expect(playing(advance(queue, 'ended').queue)).toBe(1);
    expect(playing(retreat(jumpTo(queue, queue.entries[0]!.id)))).toBe(3);
  });

  test('one: replays when a track ends, but the next button still moves on', () => {
    const queue = setRepeat(start([1, 2, 3], 0), 'one');
    expect(playing(advance(queue, 'ended').queue)).toBe(1);
    expect(playing(advance(queue, 'skip').queue)).toBe(2);
    const last = jumpTo(queue, queue.entries[2]!.id);
    expect(playing(advance(last, 'skip').queue)).toBe(1);
  });

  test('all: tracks queued by hand play once and do not come round again', () => {
    const queue = addToQueue(setRepeat(start([1, 2]), 'all'), [9]);
    expect(playThrough(queue, 7)).toEqual([1, 9, 2, 1, 2, 1, 2]);
  });
});

describe('queueing by hand', () => {
  test('"Play next" goes straight after the current track, the latest first', () => {
    const queue = playNext(playNext(start([1, 2, 3]), [8]), [9]);
    expect(upNext(queue)).toEqual([9, 8, 2, 3]);
  });

  test('"Add to queue" keeps the order of requests, ahead of the rest of the list', () => {
    const queue = addToQueue(addToQueue(start([1, 2, 3]), [8]), [9]);
    expect(upNext(queue)).toEqual([8, 9, 2, 3]);
  });

  test('queued tracks survive starting another list', () => {
    const queue = start([5, 6], 0, addToQueue(start([1, 2]), [9]));
    expect(tracks(queue)).toEqual([5, 9, 6]);
  });

  test('queued tracks already heard do not come back when another list starts', () => {
    const heard = advance(advance(addToQueue(start([1, 2]), [9]), 'skip').queue, 'skip').queue;
    expect(tracks(start([5, 6], 0, heard))).toEqual([5, 6]);
  });

  test('adding to an empty queue makes the track current', () => {
    const queue = addToQueue(EMPTY_QUEUE, [4, 5]);
    expect(playing(queue)).toBe(4);
    expect(upNext(queue)).toEqual([5]);
  });

  test('clearing "Up next" keeps the current track and the history', () => {
    const queue = clearUpcoming(start([1, 2, 3, 4], 1));
    expect(tracks(queue)).toEqual([1, 2]);
    expect(playing(queue)).toBe(2);
  });
});

describe('removing tracks', () => {
  test('removing the current track moves on to the next one', () => {
    const queue = start([1, 2, 3], 1);
    const result = removeEntries(queue, (entry) => entry.trackId === 2);
    expect(result).toMatchObject({ removedCurrent: true, stopped: false });
    expect(playing(result.queue)).toBe(3);
  });

  test('removing the current track at the end stops, or wraps under repeat all', () => {
    const queue = start([1, 2, 3], 2);
    const off = removeEntries(queue, (entry) => entry.trackId === 3);
    expect(off).toMatchObject({ removedCurrent: true, stopped: true });
    expect(playing(off.queue)).toBe(2);

    const all = removeEntries(setRepeat(queue, 'all'), (entry) => entry.trackId === 3);
    expect(all).toMatchObject({ removedCurrent: true, stopped: false });
    expect(playing(all.queue)).toBe(1);
  });

  test('removing earlier or later tracks leaves the current one alone', () => {
    const queue = start([1, 2, 3, 4], 2);
    const result = removeEntries(queue, (entry) => entry.trackId === 1 || entry.trackId === 4);
    expect(result).toMatchObject({ removedCurrent: false, stopped: false });
    expect(playing(result.queue)).toBe(3);
    expect(tracks(result.queue)).toEqual([2, 3]);
  });

  test('removing the only track empties the queue', () => {
    const result = removeEntries(start([1]), () => true);
    expect(result).toMatchObject({ removedCurrent: true, stopped: true });
    expect(result.queue.index).toBe(-1);
    expect(result.queue.context).toBeNull();
  });

  test('a track removed while shuffled does not return when shuffle goes off', () => {
    const shuffled = setShuffle(start([1, 2, 3, 4, 5]), true, seededRandom(3));
    const { queue } = removeEntries(shuffled, (entry) => entry.trackId === 4);
    expect(tracks(setShuffle(queue, false))).toEqual([1, 2, 3, 5]);
  });
});

test('a track that turns out to be another one is replaced in all its slots', () => {
  const queue = addToQueue(start([1, 2, 3], 1), [2]);
  const merged = replaceTrack(queue, 2, 9);
  expect(tracks(merged)).toEqual([1, 9, 9, 3]);
  expect(currentEntry(merged)!.id).toBe(currentEntry(queue)!.id);
  expect(replaceTrack(queue, 7, 9)).toBe(queue);
});

describe('shuffle', () => {
  test('keeps the current track playing and covers the whole list', () => {
    const queue = setShuffle(start([1, 2, 3, 4, 5], 3), true, seededRandom(7));
    expect(playing(queue)).toBe(4);
    expect(queue.index).toBe(0);
    expect(playThrough(queue).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  test('turning it off restores the list order from the current track', () => {
    const shuffled = setShuffle(start([1, 2, 3, 4, 5]), true, seededRandom(7));
    const later = jumpTo(shuffled, entryOf(shuffled, 3).id);
    const restored = setShuffle(later, false);
    expect(tracks(restored)).toEqual([1, 2, 3, 4, 5]);
    expect(playing(restored)).toBe(3);
  });

  test('tracks queued by hand keep their turn when shuffle is toggled', () => {
    const queue = addToQueue(start([1, 2, 3, 4], 1), [9]);
    const on = setShuffle(queue, true, seededRandom(5));
    expect(upNext(on)[0]).toBe(9);
    const off = setShuffle(on, false);
    expect(tracks(off)).toEqual([1, 2, 9, 3, 4]);
    expect(playing(off)).toBe(2);
  });

  test('turning it off while a hand-queued track plays continues after the last list track', () => {
    let queue = setShuffle(start([1, 2, 3, 4]), true, seededRandom(2));
    queue = jumpTo(queue, entryOf(queue, 2).id);
    queue = advance(playNext(queue, [9]), 'skip').queue;
    expect(playing(queue)).toBe(9);
    const off = setShuffle(queue, false);
    expect(playing(off)).toBe(9);
    expect(upNext(off)).toEqual([3, 4]);
  });

  test('a list started with shuffle on begins with the chosen track', () => {
    const queue = startQueue(EMPTY_QUEUE, {
      trackIds: [1, 2, 3, 4],
      startIndex: 2,
      context: LIBRARY,
      shuffle: true,
      random: seededRandom(4),
    });
    expect(playing(queue)).toBe(3);
    expect(tracks(queue).toSorted()).toEqual([1, 2, 3, 4]);
  });

  test('without a chosen track, shuffle picks the first one at random', () => {
    const firsts = new Set(
      Array.from({ length: 40 }, (_, seed) =>
        playing(
          startQueue(EMPTY_QUEUE, {
            trackIds: [1, 2, 3, 4],
            context: LIBRARY,
            shuffle: true,
            random: seededRandom(seed),
          })
        )
      )
    );
    expect(firsts).toEqual(new Set([1, 2, 3, 4]));
  });

  test('every position is equally likely', () => {
    const random = seededRandom(99);
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 8000; i++) {
      const queue = startQueue(EMPTY_QUEUE, {
        trackIds: [1, 2, 3, 4],
        context: LIBRARY,
        shuffle: true,
        random,
      });
      counts[tracks(queue).indexOf(1)]!++;
    }
    for (const count of counts) expect(Math.abs(count - 2000)).toBeLessThan(200);
  });
});

describe('jumping ahead', () => {
  const queue = addToQueue(start([1, 2, 3, 4]), [8, 9]);

  test('to a track of the list keeps what was queued by hand next in line', () => {
    const jumped = jumpTo(queue, entryOf(queue, 3).id);
    expect(playing(jumped)).toBe(3);
    expect(upNext(jumped)).toEqual([8, 9, 4]);
    expect(tracks(jumped)).toEqual([1, 2, 3, 8, 9, 4]);
  });

  test('to a queued track passes over the ones before it', () => {
    const jumped = jumpTo(queue, entryOf(queue, 9).id);
    expect(playing(jumped)).toBe(9);
    expect(upNext(jumped)).toEqual([2, 3, 4]);
  });
});

describe('reordering', () => {
  const kinds = (queue: QueueState) =>
    queue.entries.slice(queue.index + 1).map(({ origin, trackId }) => `${origin} ${trackId}`);

  test('a queued track that is dragged into the list becomes part of it', () => {
    const queue = moveEntry(addToQueue(start([1, 2, 3, 4]), [8, 9]), 1, 4);
    expect(kinds(queue)).toEqual(['user 9', 'context 2', 'context 3', 'context 8', 'context 4']);
    const toggled = setShuffle(setShuffle(queue, true, seededRandom(3)), false);
    expect(tracks(toggled)).toEqual([1, 9, 2, 3, 8, 4]);
  });

  test('a track of the list that is dragged between queued ones joins them', () => {
    const queue = moveEntry(addToQueue(start([1, 2, 3, 4]), [8, 9]), 5, 2);
    expect(kinds(queue)).toEqual(['user 8', 'user 4', 'user 9', 'context 2', 'context 3']);
  });

  test('between the two sections a track stays what it is', () => {
    const queue = addToQueue(start([1, 2, 3, 4]), [8, 9]);
    expect(kinds(moveEntry(queue, 1, 2))).toEqual(['user 9', 'user 8', 'context 2', 'context 3', 'context 4']);
    expect(kinds(moveEntry(queue, 5, 3))).toEqual(['user 8', 'user 9', 'context 4', 'context 2', 'context 3']);
  });

  test('with shuffle on, a queued track dragged into the list keeps its place there afterwards', () => {
    const shuffled = addToQueue(setShuffle(start([1, 2, 3, 4]), true, seededRandom(3)), [9]);
    const [, , above] = shuffled.entries;
    const queue = moveEntry(shuffled, 1, 2);
    expect(kinds(queue)[1]).toBe('context 9');
    const list = tracks(setShuffle(queue, false));
    expect(list.toSorted()).toEqual([1, 2, 3, 4, 9]);
    expect(list.indexOf(9)).toBe(list.indexOf(above!.trackId) + 1);
  });

  test('moves a track and keeps the current one playing', () => {
    const queue = moveEntry(start([1, 2, 3, 4], 1), 3, 0);
    expect(tracks(queue)).toEqual([4, 1, 2, 3]);
    expect(playing(queue)).toBe(2);
  });

  test('a manual order without shuffle survives shuffle on and off', () => {
    const moved = moveEntry(start([1, 2, 3, 4]), 3, 1);
    const toggled = setShuffle(setShuffle(moved, true, seededRandom(1)), false);
    expect(tracks(toggled)).toEqual([1, 4, 2, 3]);
  });

  test('positions outside the queue are ignored', () => {
    const queue = start([1, 2, 3]);
    expect(moveEntry(queue, 0, 3)).toBe(queue);
    expect(moveEntry(queue, 7, 0)).toBe(queue);
    expect(moveEntry(queue, 1, -1)).toBe(queue);
  });
});

describe('looking ahead', () => {
  test('lists what will play, without wrapping when repeat is off', () => {
    const queue = start([1, 2, 3], 1);
    expect(upcomingEntries(queue, 5).map((entry) => entry.trackId)).toEqual([3]);
    expect(previousEntries(queue, 5).map((entry) => entry.trackId)).toEqual([1]);
  });

  test('wraps under repeat, even with a single track', () => {
    const queue = setRepeat(start([1, 2, 3], 1), 'all');
    expect(upcomingEntries(queue, 5).map((entry) => entry.trackId)).toEqual([3, 1, 2, 3, 1]);
    const single = setRepeat(start([7]), 'one');
    expect(upcomingEntries(single, 3).map((entry) => entry.trackId)).toEqual([7, 7, 7]);
  });
});

describe('saving and restoring', () => {
  test('a saved queue comes back identical', () => {
    let queue = setRepeat(setShuffle(start([1, 2, 3, 4], 2), true, seededRandom(8)), 'all');
    queue = addToQueue(advance(queue, 'skip').queue, [9]);
    const restored = restoreQueue(serializeQueue(queue), currentEntry(queue)!.id, () => true);
    expect(restored).toEqual(queue);
  });

  test('tracks that are gone are left out', () => {
    const queue = start([1, 2, 3, 4], 1);
    const restored = restoreQueue(
      serializeQueue(queue),
      currentEntry(queue)!.id,
      (trackId) => trackId !== 2
    );
    expect(tracks(restored)).toEqual([1, 3, 4]);
    expect(playing(restored)).toBe(3);
  });

  test.each(['', 'null', '{}', '{"v":1}', '{"v":2,"e":[],"s":[]}', '[]'])(
    'damaged data %j gives an empty queue',
    (json) => {
      expect(restoreQueue(json, 1, () => true)).toEqual(EMPTY_QUEUE);
    }
  );
});

describe('any sequence of actions', () => {
  type Action = (queue: QueueState, random: () => number) => QueueState;

  const pick = (queue: QueueState, n: number) => queue.entries[n % queue.entries.length];
  const action: fc.Arbitrary<Action> = fc.oneof(
    fc.constant<Action>((q) => advance(q, 'skip').queue),
    fc.constant<Action>((q) => advance(q, 'ended').queue),
    fc.constant<Action>((q) => retreat(q)),
    fc.constant<Action>((q) => clearUpcoming(q)),
    fc.boolean().map<Action>((on) => (q, random) => setShuffle(q, on, random)),
    fc.constantFrom('off' as const, 'all' as const, 'one' as const).map<Action>(
      (mode) => (q) => setRepeat(q, mode)
    ),
    fc.nat(50).map<Action>((n) => (q) => jumpTo(q, pick(q, n)?.id ?? -1)),
    fc.array(fc.integer({ min: 100, max: 105 }), { maxLength: 3 }).map<Action>(
      (ids) => (q) => playNext(q, ids)
    ),
    fc.array(fc.integer({ min: 100, max: 105 }), { maxLength: 3 }).map<Action>(
      (ids) => (q) => addToQueue(q, ids)
    ),
    fc.nat(50).map<Action>((n) => (q) => {
      const target = pick(q, n);
      return removeEntries(q, (entry) => entry === target).queue;
    }),
    fc.tuple(fc.nat(50), fc.nat(50)).map<Action>(
      ([from, to]) =>
        (q) =>
          moveEntry(q, from % (q.entries.length || 1), to % (q.entries.length || 1))
    ),
    fc.nat(8).map<Action>(
      (length) => (q, random) =>
        startQueue(q, {
          trackIds: Array.from({ length }, (_, i) => i + 1),
          context: LIBRARY,
          random,
        })
    )
  );

  test('never breaks the queue', async () => {
    await fc.assert(
      fc.property(fc.nat(), fc.array(action, { maxLength: 40 }), (seed, actions) => {
        const random = seededRandom(seed);
        let queue = start([1, 2, 3, 4, 5, 6], 2);
        for (const act of actions) {
          const before = queue;
          queue = act(queue, random);

          const ids = queue.entries.map((entry) => entry.id);
          expect(new Set(ids).size).toBe(ids.length);
          expect(Math.max(0, ...ids)).toBeLessThan(queue.nextId);
          if (ids.length === 0) expect(queue.index).toBe(-1);
          else expect(currentEntry(queue)).toBeDefined();

          const context = queue.entries.filter((e) => e.origin === 'context').map((e) => e.id);
          expect([...queue.sourceOrder].sort((a, b) => a - b)).toEqual(
            context.sort((a, b) => a - b)
          );
          if (!queue.shuffle && !before.shuffle) {
            expect(queue.sourceOrder).toEqual(
              queue.entries.filter((e) => e.origin === 'context').map((e) => e.id)
            );
          }
        }
      }),
      { numRuns: 1500, seed: SEED }
    );
  });

  test('toggling shuffle never changes the current track or loses one that is still to come', async () => {
    await fc.assert(
      fc.property(fc.nat(), fc.array(action, { maxLength: 20 }), (seed, actions) => {
        const random = seededRandom(seed);
        const queue = actions.reduce((q, act) => act(q, random), start([1, 2, 3, 4, 5, 6], 2));
        const toggled = setShuffle(queue, !queue.shuffle, random);
        expect(currentEntry(toggled)).toEqual(currentEntry(queue));
        const upcoming = queue.entries.slice(queue.index + 1).filter((e) => e.origin === 'user');
        const kept = new Set(toggled.entries.map((entry) => entry.id));
        expect(upcoming.every((entry) => kept.has(entry.id))).toBe(true);
        expect([...toggled.sourceOrder].sort()).toEqual([...queue.sourceOrder].sort());
      }),
      { numRuns: 1000, seed: SEED }
    );
  });

  test('going forward, what was queued by hand stays in one piece ahead of the list', async () => {
    const ahead = (queue: QueueState, n: number) =>
      queue.index + 1 + (n % Math.max(1, queue.entries.length - queue.index - 1));
    const forward: fc.Arbitrary<Action> = fc.oneof(
      fc.constant<Action>((q) => advance(q, 'skip').queue),
      fc.boolean().map<Action>((on) => (q, random) => setShuffle(q, on, random)),
      fc.nat(50).map<Action>((n) => (q) => jumpTo(q, q.entries[ahead(q, n)]?.id ?? -1)),
      fc.constant<Action>((q) => playNext(q, [100, 101])),
      fc.constant<Action>((q) => addToQueue(q, [102])),
      fc.tuple(fc.nat(50), fc.nat(50)).map<Action>(
        ([from, to]) => (q) => moveEntry(q, ahead(q, from), ahead(q, to))
      ),
      fc.nat(50).map<Action>((n) => (q) => {
        const target = q.entries[ahead(q, n)];
        return removeEntries(q, (entry) => entry === target).queue;
      })
    );
    await fc.assert(
      fc.property(fc.nat(), fc.array(forward, { maxLength: 40 }), (seed, actions) => {
        const random = seededRandom(seed);
        let queue = setRepeat(start([1, 2, 3, 4, 5, 6]), 'all');
        for (const act of actions) {
          queue = act(queue, random);
          const origins = queue.entries.slice(queue.index + 1).map((entry) => entry.origin);
          const byHand = origins.filter((origin) => origin === 'user').length;
          expect(origins.lastIndexOf('user')).toBe(byHand - 1);
        }
      }),
      { numRuns: 1000, seed: SEED }
    );
  });
});

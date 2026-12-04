// How many hints a player has had on each puzzle. A puzzle gives a few hints
// and no more, so a hint is a way through a hard moment, not a way to have
// the puzzle solved for you. The count is remembered on this device, per
// puzzle, so reloading the page does not hand the hints back.

/** The most hints one player gets on one puzzle. */
export const HINTS_PER_PUZZLE = 3;

const STORAGE_KEY = 'twin-shadows.hints';
/** Counts are kept for this many puzzles, newest last; older ones are dropped. */
const PUZZLES_REMEMBERED = 8;

/** Hints used so far on each remembered puzzle, oldest first. */
export type HintCounts = readonly (readonly [string, number])[];

/** Reads what was stored. Anything that is not a list of [puzzle, count] pairs counts as nothing. */
export const parseCounts = (text: string | null): HintCounts => {
  if (text === null) return [];
  try {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) return [];
    const counts: [string, number][] = [];
    for (const entry of value) {
      if (!Array.isArray(entry)) continue;
      const [puzzle, used]: unknown[] = entry;
      if (typeof puzzle === 'string' && typeof used === 'number' && Number.isInteger(used) && used >= 0) {
        counts.push([puzzle, used]);
      }
    }
    return counts;
  } catch {
    return [];
  }
};

/** Hints already used on a puzzle. */
export const usedOn = (counts: HintCounts, puzzle: string): number =>
  counts.find(([name]) => name === puzzle)?.[1] ?? 0;

/** Hints still to be had on a puzzle: never below zero. */
export const leftOn = (counts: HintCounts, puzzle: string): number =>
  Math.max(HINTS_PER_PUZZLE - usedOn(counts, puzzle), 0);

/** The counts after one more hint on a puzzle. That puzzle moves to the end; the oldest drop off. */
export const afterHint = (counts: HintCounts, puzzle: string): HintCounts =>
  [...counts.filter(([name]) => name !== puzzle), [puzzle, usedOn(counts, puzzle) + 1] as const].slice(
    -PUZZLES_REMEMBERED
  );

/** Somewhere to keep the counts: the browser's storage, or anything shaped like it. */
export type HintStore = { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void };

export type HintBudget = {
  /** Hints still to be had on this puzzle. */
  left: () => number;
  /** Uses one hint. Returns how many are left after it. */
  spend: () => number;
};

/**
 * The hints for one puzzle. Storage can be missing or refuse to work; the
 * count is then kept for as long as the page is open, which is the most that
 * can be done.
 */
export const createHintBudget = (puzzle: string, store: HintStore | null): HintBudget => {
  let kept: HintCounts = [];
  const read = (): HintCounts => {
    try {
      const stored = store ? parseCounts(store.getItem(STORAGE_KEY)) : [];
      // Whichever has seen more hints on this puzzle is right: storage may have been cleared or refused a write.
      if (usedOn(stored, puzzle) >= usedOn(kept, puzzle)) kept = stored;
    } catch {
      // Storage is unavailable; what this page remembers stands.
    }
    return kept;
  };
  return {
    left: () => leftOn(read(), puzzle),
    spend: () => {
      kept = afterHint(read(), puzzle);
      try {
        store?.setItem(STORAGE_KEY, JSON.stringify(kept));
      } catch {
        // Storage is unavailable; the page remembers for now.
      }
      return leftOn(kept, puzzle);
    },
  };
};

/** The browser's own storage, or null where there is none to be had. */
export const deviceHintStore = (): HintStore | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

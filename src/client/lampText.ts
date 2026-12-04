// What the Hint button says. The step itself comes from src/shared/suggest.ts
// and is marked on the board; these are the words that go with it. No DOM.

import type { Suggestion } from '../shared/suggest';
import { HINTS_PER_PUZZLE } from './hintBudget';
import type { Mode } from './store';

/** Said once to a new player who has stopped for a while on a real puzzle. */
export const NUDGE_TEXT = `Stuck? Tap Hint to see where a block can go. You get ${HINTS_PER_PUZZLE} for each puzzle.`;

/** Added to the last hint a puzzle gives, so the player knows there are no more. */
export const LAST_HINT_NOTE = 'That was your last hint for this puzzle.';

/** What the button is called for a screen reader: how many hints are left, when they are counted. */
export const hintButtonLabel = (left: number | null): string => {
  if (left === null) return 'Hint';
  if (left === 0) return 'No hints left for this puzzle';
  return left === 1 ? 'Hint. 1 left for this puzzle' : `Hint. ${left} left for this puzzle`;
};

/** Said when there is nothing left to suggest. */
export const NOTHING_TO_SUGGEST = 'Both shadows match. Use fewer blocks for more stars.';

/**
 * A suggestion in words. The step is also marked on the board; the words say
 * what to do about it, and which of Add and Remove it needs when the other is on.
 */
export const suggestionText = (suggestion: Suggestion, mode: Mode): string => {
  if (suggestion.kind === 'add') {
    return mode === 'add' ? 'Try a block here.' : 'Try a block here. Switch to Add first.';
  }
  const what =
    suggestion.why === 'outside'
      ? 'The red block casts shadow outside the shape.'
      : 'The red block has nothing holding it up.';
  return mode === 'remove' ? `${what} Tap it to take it away.` : `${what} Switch to Remove and tap it.`;
};

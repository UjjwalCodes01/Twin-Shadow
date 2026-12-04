import { describe, expect, it } from 'vitest';
import { isSolved } from '../../shared/logic';
import type { Puzzle } from '../../shared/puzzle';
import { suggest } from '../../shared/suggest';
import { QUEUE } from './queue';

/** Follows the Hint button's steps from an empty board until it has none left. */
const followHints = (puzzle: Puzzle): Set<string> => {
  const blocks = new Set<string>();
  const limit = puzzle.size.w * puzzle.size.d * puzzle.size.h;
  for (let step = suggest(blocks, puzzle), taken = 0; step !== null; step = suggest(blocks, puzzle), taken++) {
    if (taken > limit) throw new Error(`The hints for puzzle ${puzzle.number} did not finish`);
    if (step.kind === 'add') blocks.add(step.key);
    else blocks.delete(step.key);
  }
  return blocks;
};

describe('the Hint button on the generated queue', () => {
  it('leads to a solved board on every puzzle', () => {
    for (const puzzle of QUEUE) {
      expect(isSolved(followHints(puzzle), puzzle), `puzzle ${puzzle.number}`).toBe(true);
    }
  });

  it('never reaches par, and mostly ends well over it: the fewest blocks stay the player`s to find', () => {
    const over = QUEUE.map((puzzle) => followHints(puzzle).size - puzzle.par);
    expect(Math.min(...over)).toBeGreaterThanOrEqual(1);
    // Three stars are never to be had by following hints, and two only now and then.
    const twoStars = over.filter((extra) => extra <= 3).length;
    expect(twoStars / QUEUE.length).toBeLessThan(0.25);
  });
});

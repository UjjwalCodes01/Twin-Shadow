import { describe, expect, it } from 'vitest';
import { castShadows } from './community';
import { findFloating, isSolved, parseKey, parseSilhouette } from './logic';
import { TEST_PUZZLE, TEST_SOLUTION, type Puzzle } from './puzzle';
import { suggest } from './suggest';

/** Follows the hints from a starting board until there are none left. Returns the board and the steps taken. */
const follow = (puzzle: Puzzle, start: readonly string[] = []) => {
  const blocks = new Set(start);
  const steps: string[] = [];
  const limit = puzzle.size.w * puzzle.size.d * puzzle.size.h * 2 + start.length;
  for (let step = suggest(blocks, puzzle); step !== null; step = suggest(blocks, puzzle)) {
    if (step.kind === 'add') blocks.add(step.key);
    else blocks.delete(step.key);
    steps.push(`${step.kind} ${step.key}`);
    if (steps.length > limit) throw new Error(`The hints did not finish: ${steps.slice(-6).join(', ')}`);
  }
  return { blocks, steps };
};

/** A puzzle made from a sculpture, as a player's puzzle is. */
const puzzleFrom = (sculpture: readonly string[], edge: number): Puzzle => {
  const size = { w: edge, d: edge, h: edge };
  const { frontRows, sideRows } = castShadows(new Set(sculpture), size);
  return { id: 'made', number: 0, tier: 1, size, front: frontRows, side: sideRows, par: sculpture.length };
};

describe('suggest', () => {
  it('starts an empty board with a block on the floor that fills a cell of both shapes', () => {
    const step = suggest(new Set(), TEST_PUZZLE);
    expect(step?.kind).toBe('add');
    const { x, y, z } = parseKey(step?.key ?? '');
    expect(y).toBe(0);
    expect(parseSilhouette(TEST_PUZZLE.front)[0]?.[x]).toBe(true);
    expect(parseSilhouette(TEST_PUZZLE.side)[0]?.[z]).toBe(true);
  });

  it('has nothing to suggest on a solved board', () => {
    expect(suggest(new Set(TEST_SOLUTION), TEST_PUZZLE)).toBeNull();
  });

  it('says to take away a block whose shadow falls outside a shape, before anything else', () => {
    // The top row of both shapes is empty, so a block up there is outside both.
    const blocks = new Set(['0,0,0', '0,1,0', '0,2,0']);
    expect(suggest(blocks, TEST_PUZZLE)).toEqual({ kind: 'remove', key: '0,2,0', why: 'outside' });
  });

  it('takes the highest of the blocks in the way first', () => {
    // The front shape has a gap at the floor in its middle column: both of these are outside.
    const blocks = new Set(['1,0,0', '1,2,0', '0,0,0']);
    expect(suggest(blocks, TEST_PUZZLE)).toMatchObject({ kind: 'remove', key: '1,2,0' });
  });

  it('says to take away a block with nothing holding it up', () => {
    const blocks = new Set(['0,0,0', '2,1,0']);
    expect(findFloating(blocks)).toEqual(['2,1,0']);
    expect(suggest(blocks, TEST_PUZZLE)).toEqual({ kind: 'remove', key: '2,1,0', why: 'floating' });
  });

  it('only ever suggests a block that rests on the floor or against a block, and casts no shadow outside', () => {
    const front = parseSilhouette(TEST_PUZZLE.front);
    const side = parseSilhouette(TEST_PUZZLE.side);
    const blocks = new Set<string>();
    for (let step = suggest(blocks, TEST_PUZZLE); step !== null; step = suggest(blocks, TEST_PUZZLE)) {
      expect(step.kind).toBe('add');
      const { x, y, z } = parseKey(step.key);
      expect(front[y]?.[x], step.key).toBe(true);
      expect(side[y]?.[z], step.key).toBe(true);
      blocks.add(step.key);
      expect(findFloating(blocks), step.key).toEqual([]);
    }
    expect(isSolved(blocks, TEST_PUZZLE)).toBe(true);
  });

  it('gives the same step every time for the same board', () => {
    const blocks = new Set(['0,0,0', '2,0,2']);
    expect(suggest(blocks, TEST_PUZZLE)).toEqual(suggest(new Set([...blocks].reverse()), TEST_PUZZLE));
  });

  it('fills one cell of one shape at a time where it can, leaving the blocks that fill two for the player', () => {
    const front = parseSilhouette(TEST_PUZZLE.front);
    const side = parseSilhouette(TEST_PUZZLE.side);
    // After the first block, a cell of each shape is lit. The next step fills one new cell, not two.
    const first = suggest(new Set(), TEST_PUZZLE);
    const blocks = new Set([first?.key ?? '']);
    const second = suggest(blocks, TEST_PUZZLE);
    const one = parseKey(first?.key ?? '');
    const two = parseKey(second?.key ?? '');
    expect(front[two.y]?.[two.x] && side[two.y]?.[two.z]).toBe(true);
    const newFront = !(two.x === one.x && two.y === one.y);
    const newSide = !(two.z === one.z && two.y === one.y);
    expect(Number(newFront) + Number(newSide)).toBe(1);
  });

  it('leads to a solved board from an empty one', () => {
    const { blocks } = follow(TEST_PUZZLE);
    expect(isSolved(blocks, TEST_PUZZLE)).toBe(true);
    // A way to solve it, not the best way: par is still for the player to find.
    expect(blocks.size).toBeGreaterThan(TEST_PUZZLE.par);
  });

  it('leads to a solved board from a mess: blocks outside the shapes, and blocks left hanging', () => {
    const mess = ['1,0,0', '1,1,0', '1,2,0', '0,2,2', '2,2,2', '0,0,1', '2,1,1'];
    const { blocks, steps } = follow(TEST_PUZZLE, mess);
    expect(isSolved(blocks, TEST_PUZZLE)).toBe(true);
    expect(steps.some((step) => step.startsWith('remove'))).toBe(true);
  });

  it('builds a way up to a cell that nothing on the board reaches yet', () => {
    // An arch: the top of it can only be reached by first building a leg that fills nothing new.
    const arch = ['0,0,0', '0,1,0', '0,2,0', '1,2,0', '2,2,0', '2,1,0', '2,0,0', '0,0,1', '0,0,2'];
    const puzzle = puzzleFrom(arch, 3);
    const { blocks } = follow(puzzle);
    expect(isSolved(blocks, puzzle)).toBe(true);
  });

  it('finishes a board the player has half built, keeping what they placed', () => {
    const begun = TEST_SOLUTION.slice(0, 3);
    const { blocks, steps } = follow(TEST_PUZZLE, begun);
    expect(isSolved(blocks, TEST_PUZZLE)).toBe(true);
    expect(steps.every((step) => step.startsWith('add'))).toBe(true);
    for (const key of begun) expect(blocks.has(key)).toBe(true);
  });
});

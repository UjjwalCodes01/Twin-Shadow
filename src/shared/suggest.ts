// The Hint button's answer: one next step for a player who is stuck. Pure
// functions, like the rules they are built on.
//
// It is worked out from the two target shadows and the blocks on the board,
// which the player can see for themselves. No solution is used or needed, so
// nothing here gives away an answer the server keeps. It finds a way to solve
// the puzzle, not the way with the fewest blocks: par is still the player's.

import {
  findFloating,
  parseKey,
  parseSilhouette,
  projectFront,
  projectSide,
  toKey,
  type Blocks,
  type Grid,
} from './logic';
import type { Puzzle } from './puzzle';

/**
 * One step: put a block at `key`, or take the block at `key` away because its
 * shadow falls outside a shape or because nothing holds it up.
 */
export type Suggestion =
  | { kind: 'add'; key: string }
  | { kind: 'remove'; key: string; why: 'outside' | 'floating' };

const STEPS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const lit = (grid: Grid, row: number, column: number): boolean => grid[row]?.[column] ?? false;

/** Lowest first, then left to right, then front to back: the same answer every time for the same board. */
const inOrder = (a: string, b: string): number => {
  const first = parseKey(a);
  const second = parseKey(b);
  return first.y - second.y || first.x - second.x || first.z - second.z;
};

/**
 * The next step towards solving `puzzle` from `blocks`, or null when it is
 * solved already. A block that is in the way comes first, the highest of
 * them, which is the least likely to be holding another up. Otherwise it is a block to
 * add: one whose two shadows both fall inside the shapes, that rests on the
 * floor or against a block already there, and that fills something still
 * missing. When no such block fills anything yet, it is the first block of
 * the shortest way to one that does.
 */
export const suggest = (blocks: Blocks, puzzle: Puzzle): Suggestion | null => {
  const { size } = puzzle;
  const front = parseSilhouette(puzzle.front);
  const side = parseSilhouette(puzzle.side);
  /** A cell whose two shadows both fall inside the shapes: the only cells a solution can use. */
  const allowed = (x: number, y: number, z: number): boolean =>
    x >= 0 && x < size.w && y >= 0 && y < size.h && z >= 0 && z < size.d && lit(front, y, x) && lit(side, y, z);

  const outside = [...blocks].filter((key) => {
    const { x, y, z } = parseKey(key);
    return !allowed(x, y, z);
  });
  if (outside.length > 0) {
    const [highest] = outside.sort((a, b) => -inOrder(a, b));
    if (highest !== undefined) return { kind: 'remove', key: highest, why: 'outside' };
  }
  const [floating] = findFloating(blocks).sort((a, b) => -inOrder(a, b));
  if (floating !== undefined) return { kind: 'remove', key: floating, why: 'floating' };

  const castFront = projectFront(blocks, size);
  const castSide = projectSide(blocks, size);
  /** How many still-empty cells of the two shapes a block here would fill: 0, 1 or 2. */
  const gain = (x: number, y: number, z: number): number =>
    (lit(castFront, y, x) ? 0 : 1) + (lit(castSide, y, z) ? 0 : 1);

  // Every allowed, empty cell a tap could fill now: on the floor, or against a block.
  const open: string[] = [];
  for (let y = 0; y < size.h; y++) {
    for (let x = 0; x < size.w; x++) {
      for (let z = 0; z < size.d; z++) {
        if (!allowed(x, y, z) || blocks.has(toKey(x, y, z))) continue;
        const rests = y === 0 || STEPS.some(([dx, dy, dz]) => blocks.has(toKey(x + dx, y + dy, z + dz)));
        if (rests) open.push(toKey(x, y, z));
      }
    }
  }

  const gainOf = (key: string): number => {
    const { x, y, z } = parseKey(key);
    return gain(x, y, z);
  };
  // Of the blocks that fill something, the one that fills least: one cell of
  // one shape where it can. That is always a sound next step, and it leaves
  // the clever blocks, the ones that fill a cell of both shapes at once, for
  // the player to find. They are what par is made of.
  const useful = open.filter((candidate) => gainOf(candidate) > 0);
  if (useful.length > 0) {
    const least = Math.min(...useful.map(gainOf));
    const [key] = useful.filter((candidate) => gainOf(candidate) === least).sort(inOrder);
    return key === undefined ? null : { kind: 'add', key };
  }

  // Nothing that can be placed now fills anything. Walk outwards through
  // allowed, empty cells until one does, and give the first step of that way.
  const firstStep = new Map<string, string>(open.sort(inOrder).map((key) => [key, key]));
  const queue = [...firstStep.keys()];
  for (let index = 0; index < queue.length; index++) {
    const key = queue[index];
    const start = key === undefined ? undefined : firstStep.get(key);
    if (key === undefined || start === undefined) continue;
    const { x, y, z } = parseKey(key);
    if (gain(x, y, z) > 0) return { kind: 'add', key: start };
    for (const [dx, dy, dz] of STEPS) {
      const next = toKey(x + dx, y + dy, z + dz);
      if (firstStep.has(next) || blocks.has(next) || !allowed(x + dx, y + dy, z + dz)) continue;
      firstStep.set(next, start);
      queue.push(next);
    }
  }
  // Both shadows are complete and nothing is in the way: it is solved.
  return null;
};

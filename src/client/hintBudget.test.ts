import { describe, expect, it } from 'vitest';
import {
  afterHint,
  createHintBudget,
  HINTS_PER_PUZZLE,
  leftOn,
  parseCounts,
  usedOn,
  type HintStore,
} from './hintBudget';

/** A stand-in for the browser's storage. */
const memoryStore = (): HintStore & { items: Map<string, string> } => {
  const items = new Map<string, string>();
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value) };
};

describe('the number of hints', () => {
  it('is three for each puzzle', () => {
    expect(HINTS_PER_PUZZLE).toBe(3);
    expect(leftOn([], '22:ts-0001')).toBe(3);
  });

  it('goes down by one with each hint, and never below zero', () => {
    let counts = afterHint([], 'a');
    expect([usedOn(counts, 'a'), leftOn(counts, 'a')]).toEqual([1, 2]);
    counts = afterHint(afterHint(counts, 'a'), 'a');
    expect(leftOn(counts, 'a')).toBe(0);
    expect(leftOn(afterHint(counts, 'a'), 'a')).toBe(0);
  });

  it('is counted for each puzzle on its own', () => {
    const counts = afterHint(afterHint(afterHint([], 'monday'), 'monday'), 'tuesday');
    expect(leftOn(counts, 'monday')).toBe(1);
    expect(leftOn(counts, 'tuesday')).toBe(2);
    expect(leftOn(counts, 'wednesday')).toBe(3);
  });

  it('is remembered for the last few puzzles only, newest last', () => {
    let counts = afterHint([], 'first');
    for (let day = 0; day < 8; day++) counts = afterHint(counts, `day-${day}`);
    expect(counts).toHaveLength(8);
    expect(usedOn(counts, 'first')).toBe(0);
    expect(counts.at(-1)).toEqual(['day-7', 1]);
  });
});

describe('parseCounts', () => {
  it('reads back what was stored', () => {
    const counts = afterHint(afterHint([], 'a'), 'b');
    expect(parseCounts(JSON.stringify(counts))).toEqual(counts);
  });

  it('takes anything unreadable as no hints used', () => {
    for (const text of [null, '', 'not json', '{}', '7', '[["a"]]', '[["a","two"]]', '[["a",-1]]', '[["a",1.5]]', '[[3,1]]']) {
      expect(parseCounts(text), String(text)).toEqual([]);
    }
  });

  it('keeps the good entries of a list that is partly bad', () => {
    expect(parseCounts('[["a",2],"junk",["b",1]]')).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
  });
});

describe('a puzzle`s hints', () => {
  it('start at three and are spent one at a time', () => {
    const budget = createHintBudget('22:ts-0001', memoryStore());
    expect(budget.left()).toBe(3);
    expect([budget.spend(), budget.spend(), budget.spend()]).toEqual([2, 1, 0]);
    expect(budget.left()).toBe(0);
    expect(budget.spend()).toBe(0);
  });

  it('are not handed back by reloading the page', () => {
    const store = memoryStore();
    const before = createHintBudget('22:ts-0001', store);
    before.spend();
    before.spend();
    // A new page reads the same storage.
    expect(createHintBudget('22:ts-0001', store).left()).toBe(1);
  });

  it('are fresh for the next day`s puzzle', () => {
    const store = memoryStore();
    const today = createHintBudget('22:ts-0001', store);
    today.spend();
    today.spend();
    today.spend();
    expect(createHintBudget('23:ts-0002', store).left()).toBe(3);
    expect(createHintBudget('22:ts-0001', store).left()).toBe(0);
  });

  it('are still counted where there is no storage, for as long as the page is open', () => {
    const budget = createHintBudget('22:ts-0001', null);
    expect([budget.spend(), budget.spend(), budget.spend(), budget.left()]).toEqual([2, 1, 0, 0]);
  });

  it('are still counted when storage refuses to read or write', () => {
    const broken: HintStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    const budget = createHintBudget('22:ts-0001', broken);
    expect([budget.spend(), budget.spend(), budget.left()]).toEqual([2, 1, 1]);
  });

  it('are not handed back when storage is cleared while the page is open', () => {
    const store = memoryStore();
    const budget = createHintBudget('22:ts-0001', store);
    budget.spend();
    budget.spend();
    store.items.clear();
    expect(budget.left()).toBe(1);
  });
});

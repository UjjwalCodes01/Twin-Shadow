import { describe, expect, it } from 'vitest';
import { hintButtonLabel, LAST_HINT_NOTE, NOTHING_TO_SUGGEST, NUDGE_TEXT, suggestionText } from './lampText';

describe('what the Hint button says', () => {
  it('points at a place for a block, and says to switch to Add when Remove is on', () => {
    expect(suggestionText({ kind: 'add', key: '0,0,0' }, 'add')).toBe('Try a block here.');
    expect(suggestionText({ kind: 'add', key: '0,0,0' }, 'remove')).toBe('Try a block here. Switch to Add first.');
  });

  it('says why a block is in the way, and how to take it away in either mode', () => {
    expect(suggestionText({ kind: 'remove', key: '0,2,0', why: 'outside' }, 'add')).toBe(
      'The red block casts shadow outside the shape. Switch to Remove and tap it.'
    );
    expect(suggestionText({ kind: 'remove', key: '0,2,0', why: 'outside' }, 'remove')).toBe(
      'The red block casts shadow outside the shape. Tap it to take it away.'
    );
    expect(suggestionText({ kind: 'remove', key: '2,1,0', why: 'floating' }, 'add')).toBe(
      'The red block has nothing holding it up. Switch to Remove and tap it.'
    );
  });

  it('has a line for a player who has stopped, and one for a board with nothing left to suggest', () => {
    expect(NUDGE_TEXT).toBe('Stuck? Tap Hint to see where a block can go. You get 3 for each puzzle.');
    expect(NOTHING_TO_SUGGEST).toBe('Both shadows match. Use fewer blocks for more stars.');
  });

  it('says when a hint was the last one the puzzle gives', () => {
    expect(LAST_HINT_NOTE).toBe('That was your last hint for this puzzle.');
  });

  it('names the button for a screen reader by how many hints are left', () => {
    expect(hintButtonLabel(null)).toBe('Hint');
    expect(hintButtonLabel(3)).toBe('Hint. 3 left for this puzzle');
    expect(hintButtonLabel(1)).toBe('Hint. 1 left for this puzzle');
    expect(hintButtonLabel(0)).toBe('No hints left for this puzzle');
  });
});

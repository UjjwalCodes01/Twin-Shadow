// The game itself: everything needed to put a puzzle on the board and play
// it. game.ts, the page's small first script, asks the server for the puzzle
// and loads this file at the same moment, so neither waits for the other.
// What is only wanted after the board is up (the result card, the gallery,
// making and reviewing puzzles) is in later.ts and is loaded when wanted.

import { showToast } from '@devvit/web/client';
import {
  parsePuzzleResponse,
  parseSubmitResponse,
  type Onboarding,
  type OnboardingEvent,
  type ReviewPuzzle,
  type Submission,
} from '../shared/api';
import { boardFor, type CommunityBoard } from '../shared/community';
import { diffShadow, isSolved, parseSilhouette, projectFront, projectSide } from '../shared/logic';
import { TEST_PUZZLE, TEST_SOLUTION, type Puzzle } from '../shared/puzzle';
import { suggest, type Suggestion } from '../shared/suggest';
import { createCommunityBar } from './communityBar';
import type { CommunityUi } from './communityUi';
import type { GalleryHandle } from './gallery';
import { createHintBar } from './hintBar';
import { createHintBudget, deviceHintStore, type HintBudget } from './hintBudget';
import { createHints, HINT_TEXT, SOLVE_HINT_TEXT, WARMUP_DONE_LABEL } from './hints';
import { createHud, type SubmitOutcome } from './hud';
import { attachInput } from './input';
import { journeys, NO_JOURNEY } from './journey';
import { hintButtonLabel, LAST_HINT_NOTE, NOTHING_TO_SUGGEST, NUDGE_TEXT, suggestionText } from './lampText';
import { PUZZLE_URL, retryButton, setLoadState } from './loadState';
import { makerBoard } from './maker';
import { prefersReducedMotion } from './motion';
import type { ResultCard } from './result';
import { createScene, type SceneHandle } from './scene';
import { createSounds, soundForChange, type BoardMoment } from './sound';
import { createStore, type GameState, type Store } from './store';
import { THEME } from './theme';
import { afterEvent, needsSolveHint, needsWarmup, readRemembered, remember } from './warmup';

const SUBMIT_URL = '/api/submit';
const PREFS_URL = '/api/prefs';
/** How long after a board's first frame the rest of the game is fetched in the background. */
const LATER_DELAY_MS = 400;

type Game = { store: Store; scene: SceneHandle; stop: () => void };

type GameOptions = {
  blocks?: readonly string[];
  rotation?: number;
  /** The player's stored result for this puzzle, if any. */
  submission?: Submission | null;
  /** Why Submit is off for this game, or null when it is allowed. */
  submitBlocked?: string | null;
  /** True for the post's own puzzle, which has results. The warm-up, a puzzle being made and one being tried have none. */
  results?: boolean;
  /** True for the warm-up: the test puzzle with hints, never submitted or scored. */
  warmup?: boolean;
  /** A store to build the game on, in place of a new one: the player's own, kept through maker mode. */
  store?: Store;
  /** The board a puzzle is being made on. Nothing to match, nothing scored. */
  maker?: CommunityBoard;
  /** True when the player made this puzzle: they can see its results, but cannot submit. */
  own?: boolean;
};

/** Said under the count during the warm-up, where Submit would be. */
const WARMUP_NOTE = 'Warm-up: nothing here is scored';
const MAKER_NOTE = 'Making a puzzle: nothing here is scored';
const OWN_NOTE = 'Your puzzle: you are not ranked on it';
const TRIAL_NOTE = 'Trying a puzzle: nothing here is scored';

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found;
};

const stage = element('stage');

// --- What is loaded only when wanted ------------------------------------------------
// The result card, the gallery, and making and reviewing puzzles are not
// needed to draw the board. They come in one file, fetched in the background
// once the board is up, and waited for by the first tap that wants them.

type Later = typeof import('./later');
let laterParts: Promise<Later> | null = null;

/** The rest of the game, or null when it could not be fetched: the player is told, and the next tap tries again. */
const later = async (): Promise<Later | null> => {
  laterParts ??= import('./later');
  try {
    return await laterParts;
  } catch (error) {
    console.error('Could not load the rest of the game:', error);
    laterParts = null;
    showToast("Couldn't load that. Try again.");
    return null;
  }
};

/** Fetches the rest of the game ahead of the first tap that wants it. A failure here is silent: a tap tries again. */
const fetchLaterAhead = (): void => {
  if (laterParts) return;
  const ahead = import('./later');
  laterParts = ahead;
  ahead.catch(() => {
    if (laterParts === ahead) laterParts = null;
  });
};

/**
 * Sends a sculpture to the server, which decides whether it counts. A network
 * failure or an unreadable reply becomes a short message the player can retry.
 */
const submitSculpture = async (blocks: string[]): Promise<SubmitOutcome> => {
  try {
    const response = await fetch(SUBMIT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blocks }),
    });
    const body: unknown = await response.json();
    const parsed = parseSubmitResponse(body);
    if (!parsed) throw new Error(`Unreadable reply (HTTP ${response.status})`);
    if (parsed.status === 'rejected') return { ok: false, message: parsed.message };
    // 'already-submitted' carries the first result, which is the one that counts.
    return { ok: true, submission: parsed.submission };
  } catch (error) {
    console.error(`Could not submit to ${SUBMIT_URL}:`, error);
    return { ok: false, message: "Couldn't submit. Try again." };
  }
};

let game: Game | null = null;

// --- Warm-up and hints ---------------------------------------------------------
// A first-time player gets the small test puzzle first, with hints that come
// one at a time and go when the player has done what they say. It is never
// submitted or scored, and it can be skipped. Whether a player has had it is
// remembered on the server and on this device.

const hintBar = createHintBar();
const howButton = element('how-to-play');

/** What the server says this player has still to be shown, once the puzzle has loaded. */
let onboarding: Onboarding | null = null;
/** What this device remembers them having had. */
let remembered = readRemembered();
/** The day's puzzle and how to start it: kept while the warm-up is on the board, to come back to. */
let day: { puzzle: Puzzle; options: GameOptions } | null = null;
/** The day's post number and, for a puzzle a player made, the maker's username. */
let dayCredit: { post: number; maker: string | null } | null = null;

const rememberEvent = (event: OnboardingEvent): void => {
  remembered = afterEvent(remembered, event);
  remember(event);
};

/** True while the board holds the day's own puzzle, and not the warm-up, a puzzle being made or one being tried. */
let onDay = false;
/** The store of the day's puzzle while it is on the board: maker mode borrows it and gives it back. */
let dayStore: Store | null = null;

/** Keeps the day's board exactly as it stands, to come back to after something else has had the board. */
const keepDayBoard = (): void => {
  if (!game || !day || !onDay) return;
  // Someone else's sculpture is not the player's board: go back to their own first.
  game.store.endView();
  const { blocks, rotation } = game.store.getState();
  day.options = { ...day.options, blocks: [...blocks], rotation };
};

/** Puts the day's puzzle back on the board as it was left. */
const backToDay = (): void => {
  if (day) startGame(day.puzzle, day.options);
};

/** Puts the warm-up on the board. The day's board is kept exactly as it stands. */
const startWarmup = (): void => {
  keepDayBoard();
  startGame(TEST_PUZZLE, { warmup: true, submitBlocked: WARMUP_NOTE });
};

/** Ends the warm-up, remembers how, and goes on (or back) to the day's puzzle. */
const endWarmup = (event: 'warmup-finished' | 'warmup-skipped'): void => {
  rememberEvent(event);
  backToDay();
};

// --- Making and reviewing puzzles -----------------------------------------------

/**
 * Starts a puzzle of the player's own on an empty board. Their own board is
 * set aside inside its store, undo stack and all, and comes back when they leave.
 */
const startMaking = (board: CommunityBoard): void => {
  if (!game || !onDay) return;
  const store = game.store;
  store.endView();
  store.make(board.size);
  dayStore = store;
  startGame(makerBoard(board), { maker: board, store, submitBlocked: MAKER_NOTE });
};

/** Leaves maker mode: the player's own board is back exactly as they left it. */
const stopMaking = (): void => {
  if (!dayStore || !day) return;
  dayStore.endMake();
  startGame(day.puzzle, { ...day.options, store: dayStore });
};

/** Puts a puzzle that waits for review on the board, for a moderator to try. Nothing about it is submitted. */
const tryPuzzle = (waiting: ReviewPuzzle): void => {
  keepDayBoard();
  const puzzle: Puzzle = {
    id: waiting.id,
    number: 0,
    tier: boardFor(waiting.size)?.tier ?? 1,
    size: waiting.size,
    front: waiting.front,
    side: waiting.side,
    par: waiting.par,
  };
  startGame(puzzle, { submitBlocked: TRIAL_NOTE });
  hintBar.open(null);
  hintBar.show(`Trying the puzzle by u/${waiting.maker}.`, {
    label: 'Back to review',
    run: () => {
      hintBar.close();
      backToDay();
      openReview();
    },
  });
};

/** The cards for help, making and review, once they have been loaded. */
let communityUi: CommunityUi | null = null;

/** Loads those cards the first time one is wanted. Null when they could not be fetched. */
const community = async (): Promise<CommunityUi | null> => {
  if (communityUi) return communityUi;
  const parts = await later();
  if (!parts) return null;
  communityUi ??= parts.createCommunityUi({ howToPlay: startWarmup, startMaking, stopMaking, tryPuzzle }, communityBar);
  return communityUi;
};
const openHelp = (): void => void community().then((ui) => ui?.openHelp());
const openMake = (): void => void community().then((ui) => ui?.openMake());
function openReview(): void {
  void community().then((ui) => ui?.openReview());
}

// The line under the readout: the maker's credit and, for a moderator, the way to the review.
const communityBar = createCommunityBar(openReview);

// "?" opens help: the warm-up again, or making a puzzle.
howButton.addEventListener('click', openHelp);

// --- Sound ------------------------------------------------------------------------
// Made in code, quiet, and only after the player's first tap. The mute button
// is remembered on this device and, for a logged-in player, on the server.

const MUTED_STORAGE_KEY = 'twin-shadows.muted';
const sounds = createSounds();
const soundButton = element('sound-toggle');
/** How long after a block is placed it lands: when its knock is heard. Nothing drops with reduced motion. */
const KNOCK_DELAY_MS = prefersReducedMotion() ? 0 : THEME.motion.drop.fallMs;

const showSound = (): void => {
  const on = !sounds.isMuted();
  soundButton.setAttribute('aria-pressed', String(on));
  soundButton.setAttribute('aria-label', on ? 'Sound is on. Turn it off' : 'Sound is off. Turn it on');
};

/** What this device remembers about sound, or null when it has never been set here. */
const rememberedMute = (): boolean | null => {
  try {
    const saved = localStorage.getItem(MUTED_STORAGE_KEY);
    return saved === null ? null : saved === 'true';
  } catch {
    return null;
  }
};

const setMuted = (muted: boolean, remember: boolean): void => {
  sounds.setMuted(muted);
  showSound();
  if (!remember) return;
  try {
    localStorage.setItem(MUTED_STORAGE_KEY, String(muted));
  } catch {
    // Storage is unavailable; the server may still remember.
  }
  // In the background: a logged-out visitor is refused, and the device has it anyway.
  void fetch(PREFS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ muted }),
  }).catch((error: unknown) => {
    console.error(`Could not save the sound setting at ${PREFS_URL}:`, error);
  });
};

soundButton.addEventListener('click', () => setMuted(!sounds.isMuted(), true));
setMuted(rememberedMute() ?? false, false);
// A browser lets sound start only from a touch, so it is set up on the first one.
document.addEventListener('pointerdown', () => sounds.unlock(), { once: true, capture: true });

/** Plays the board's sounds for one game. Returns a function that stops listening. */
const runSounds = (puzzle: Puzzle, store: Store, free: boolean): (() => void) => {
  const moment = (): BoardMoment => {
    const { blocks, viewing, making } = store.getState();
    return { blocks: blocks.size, viewing, making };
  };
  let before = moment();
  let solvedBefore = !free && isSolved(store.getState().blocks, puzzle);
  let solvedOnce = solvedBefore;
  return store.subscribe((state) => {
    const after = moment();
    const sound = soundForChange(before, after);
    before = after;
    if (sound === 'knock') sounds.knock(KNOCK_DELAY_MS);
    if (sound === 'lift') sounds.lift();
    // Two notes the first time this sculpture becomes a valid solve, as its last block lands.
    const solved = !free && !state.viewing && isSolved(state.blocks, puzzle);
    if (solved && !solvedBefore && !solvedOnce) {
      solvedOnce = true;
      sounds.solved();
    }
    solvedBefore = solved;
  });
};

// --- The Hint button ----------------------------------------------------------------
// A way on for a player who is stuck: one tap shows where a block can go, or
// which block is in the way. The step is worked out from the two shadows the
// player can see (suggest.ts), marked on the board, and said in the strip
// under it. It stays while the player turns the board or changes between Add
// and Remove, and goes as soon as the sculpture changes. A real puzzle gives
// only a few hints (hintBudget.ts), counted on the button; the warm-up, which
// is a lesson and never scored, gives as many as are asked for.

const lampElement = element('lamp');
if (!(lampElement instanceof HTMLButtonElement)) throw new Error('#lamp is not a button');
const lampButton = lampElement;
const lampCount = element('lamp-count');
/** How long a new player may leave the board untouched before the Hint button is pointed out to them, once. */
const NUDGE_AFTER_MS = 25000;

type Lamp = {
  /** True once the player has asked for a hint in this game. */
  used: () => boolean;
  /** True while a line of the lamp's is in the strip. */
  showing: () => boolean;
  stop: () => void;
};
const NO_LAMP: Lamp = { used: () => false, showing: () => false, stop: () => {} };

/**
 * Runs the Hint button for one game. In the warm-up the strip belongs to the
 * warm-up's own hints, and the lamp only borrows it. With `nudge`, a player
 * who has not touched the board for a while is told the button is there.
 * `budget` is how many hints this puzzle still gives, or null for no limit.
 */
const runLamp = (
  puzzle: Puzzle,
  store: Store,
  scene: SceneHandle,
  kind: 'warmup' | 'day',
  nudge: boolean,
  budget: HintBudget | null
): Lamp => {
  let used = false;
  let nudged = false;
  /**
   * The sculpture the line on show was said for, the step it points at, when
   * it points at one, and whether that step was the puzzle's last hint.
   */
  let shown: { blocks: ReadonlySet<string>; step: Suggestion | null; last: boolean } | null = null;
  let timer = 0;
  let lastBlocks = store.getState().blocks;

  const say = (line: string): void => {
    // The warm-up has the strip open already, with its Skip. A real puzzle opens it here.
    if (kind === 'day') hintBar.open(null);
    hintBar.show(line);
  };
  /** A step in words, with a note after the last hint the puzzle gives. */
  const wording = (step: Suggestion, mode: GameState['mode'], last: boolean): string =>
    last ? `${suggestionText(step, mode)} ${LAST_HINT_NOTE}` : suggestionText(step, mode);
  /** Shows on the button how many hints are left, and turns it off when there are none. */
  const showCount = (): void => {
    const left = budget ? budget.left() : null;
    lampCount.hidden = left === null;
    lampCount.textContent = left === null ? '' : `(${left})`;
    lampButton.disabled = left === 0;
    lampButton.setAttribute('aria-label', hintButtonLabel(left));
  };
  const clear = (): void => {
    if (!shown) return;
    shown = null;
    scene.setHint(null);
    // In the warm-up, its own hints take the strip back as the board changes.
    if (kind === 'day') hintBar.clear();
  };
  /** Starts the wait again: the nudge comes only after a real pause. */
  const wait = (): void => {
    window.clearTimeout(timer);
    if (!nudge || nudged || used) return;
    timer = window.setTimeout(() => {
      const { blocks, viewing } = store.getState();
      if (used || nudged || viewing || shown || isSolved(blocks, puzzle)) return;
      // Not worth pointing out a button that has nothing left to give.
      if (budget && budget.left() === 0) return;
      nudged = true;
      shown = { blocks, step: null, last: false };
      say(NUDGE_TEXT);
    }, NUDGE_AFTER_MS);
  };
  const onTap = (): void => {
    const { blocks, mode, viewing } = store.getState();
    if (viewing) return;
    // The step already on show costs nothing to look at again.
    if (shown?.step && shown.blocks === blocks) return;
    if (budget && budget.left() === 0) return;
    used = true;
    window.clearTimeout(timer);
    const step = suggest(blocks, puzzle);
    // Only a step that is shown is counted.
    const last = step !== null && budget !== null && budget.spend() === 0;
    shown = { blocks, step, last };
    scene.setHint(step);
    say(step ? wording(step, mode, last) : NOTHING_TO_SUGGEST);
    showCount();
  };
  const onChange = (state: GameState): void => {
    // Nothing to suggest on a solved board, or on someone else's sculpture.
    lampButton.hidden = state.viewing || isSolved(state.blocks, puzzle);
    if (shown && (state.blocks !== shown.blocks || state.viewing)) clear();
    // Still the same sculpture: the words follow a change between Add and Remove.
    else if (shown?.step) hintBar.show(wording(shown.step, state.mode, shown.last));
    if (state.blocks !== lastBlocks) {
      lastBlocks = state.blocks;
      wait();
    }
  };

  lampButton.addEventListener('click', onTap);
  const unsubscribe = store.subscribe(onChange);
  showCount();
  onChange(store.getState());
  wait();
  return {
    used: () => used,
    showing: () => shown !== null,
    stop: () => {
      window.clearTimeout(timer);
      unsubscribe();
      lampButton.removeEventListener('click', onTap);
      lampButton.hidden = true;
      lampButton.disabled = false;
      lampCount.hidden = true;
      scene.setHint(null);
      if (kind === 'day' && shown) hintBar.close();
      shown = null;
    },
  };
};

/**
 * Runs the warm-up's hints for one game. Returns a function that stops them.
 * A hint never takes a tap: it is a line under the board, and a light on one tile.
 */
const runWarmupHints = (puzzle: Puzzle, store: Store, scene: SceneHandle, lamp: Lamp): (() => void) => {
  const hints = createHints();
  const frontTarget = parseSilhouette(puzzle.front);
  const sideTarget = parseSilhouette(puzzle.side);
  const startRotation = store.getState().rotation;
  let turned = false;
  // The first tile pointed at is one the known solution uses, so the hint starts the player well.
  const firstTile = TEST_SOLUTION.find((key) => key.split(',')[1] === '0') ?? '0,0,0';

  const refresh = (): void => {
    const { blocks, rotation } = store.getState();
    if (rotation !== startRotation) turned = true;
    const shadows = [
      ...diffShadow(projectFront(blocks, puzzle.size), frontTarget),
      ...diffShadow(projectSide(blocks, puzzle.size), sideTarget),
    ];
    const hint = hints.update({
      blocks: blocks.size,
      extra: shadows.some((row) => row.includes('extra')),
      rotated: turned,
      hinted: lamp.used(),
      solved: isSolved(blocks, puzzle),
    });
    scene.setPulse(hint === 'place' ? firstTile : null);
    // A hint the player asked for keeps the strip until the sculpture changes.
    if (lamp.showing()) return;
    if (hint === null) hintBar.clear();
    else if (hint === 'solved') {
      hintBar.show(HINT_TEXT.solved, { label: WARMUP_DONE_LABEL, run: () => endWarmup('warmup-finished') });
    } else hintBar.show(HINT_TEXT[hint]);
  };

  hintBar.open(() => endWarmup('warmup-skipped'));
  const unsubscribe = store.subscribe(refresh);
  refresh();
  return () => {
    unsubscribe();
    hintBar.close();
  };
};

/**
 * On a real puzzle, a new player gets one hint, the first time their
 * sculpture is a valid solve. It goes when they change the sculpture or
 * submit. Returns a function that stops watching.
 */
const runSolveHint = (puzzle: Puzzle, store: Store): (() => void) => {
  /** The sculpture the hint was shown for, while it is showing. */
  let shownFor: ReadonlySet<string> | null = null;
  let given = false;
  const unsubscribe = store.subscribe((state) => {
    if (shownFor) {
      // The player has trimmed, added or turned to someone else's sculpture: the hint has done its work.
      if (state.blocks !== shownFor || state.viewing) {
        shownFor = null;
        hintBar.close();
      }
      return;
    }
    if (given || state.viewing || !isSolved(state.blocks, puzzle)) return;
    given = true;
    shownFor = state.blocks;
    rememberEvent('solve-hint-seen');
    hintBar.open(null);
    hintBar.show(SOLVE_HINT_TEXT);
  });
  return () => {
    unsubscribe();
    if (shownFor) hintBar.close();
  };
};

/** Starts a game on a fresh canvas, replacing any game already running. */
const startGame = (puzzle: Puzzle, options: GameOptions = {}): void => {
  game?.stop();
  const canvas = document.createElement('canvas');
  canvas.id = 'board';
  stage.append(canvas);

  // Maker mode borrows the player's own store and gives it back; everything else starts a new one.
  const store = options.store ?? createStore(puzzle.size, options.blocks ?? []);
  if (!options.store && options.rotation) store.rotate(options.rotation);
  const free = options.maker !== undefined;
  onDay = options.results === true;
  if (onDay) dayStore = store;
  const scene = createScene(canvas, puzzle, store, { free });
  // The credit for a puzzle a player made belongs to the day's puzzle, not to whatever else has the board.
  communityBar.setCredit(dayCredit?.post ?? 0, onDay ? (dayCredit?.maker ?? null) : null);
  const stopSounds = runSounds(puzzle, store, free);
  // A puzzle is only ever made from the cards that hold the checklist, so they are loaded by now.
  const stopMaker = options.maker && communityUi ? communityUi.runMaker(store, options.maker) : (): void => {};
  soundButton.hidden = false;
  // Journey telemetry watches the post's own puzzle only.
  const journey = options.results
    ? journeys.track(store, puzzle, { submitted: Boolean(options.submission) })
    : NO_JOURNEY;
  // The result card and the gallery lead to each other, so each gets a way to
  // open the other. They are made the first time the card is wanted, for the
  // post's own puzzle only: nothing else on the board has either.
  let stopped = false;
  let cards: { card: ResultCard; gallery: GalleryHandle } | null = null;
  let making: Promise<void> | null = null;
  const makeCards = async (): Promise<void> => {
    const parts = await later();
    // Nothing is made for a game that has ended while this was being fetched.
    if (!parts || stopped || cards) return;
    const gallery = parts.createGallery(store, { load: parts.loadGallery, backToResult: () => cards?.card.open() });
    const card = parts.createResultCard({
      load: async () => {
        const result = await parts.loadResult();
        if (result) journey.resultViewed();
        return result;
      },
      openGallery: () => {
        journey.galleryOpened();
        gallery.open();
      },
      openMake,
      share: async (tap) => {
        const outcome = await parts.shareResult(tap);
        if (outcome === 'done') journey.resultShared();
        return outcome;
      },
      answerJoin: parts.answerJoin,
    });
    cards = { card, gallery };
  };
  const openCard = (): void => {
    if (cards) {
      cards.card.open();
      return;
    }
    making ??= makeCards();
    void making.then(() => {
      // A fetch that failed leaves nothing made, and the next tap starts again.
      if (!cards) making = null;
      else if (!stopped) cards.card.open();
    });
  };
  // The app is ready once a board a player can use has been drawn: the day's
  // puzzle or the warm-up. Registered after the scene
  // asked for its first frame, so this runs once that frame has been drawn.
  if (options.results || options.warmup) requestAnimationFrame(() => journeys.boardDrawn());

  // The Hint button: in the warm-up, and on the day's puzzle until it is
  // submitted. Not for the maker of the puzzle, who knows an answer. It
  // starts before the hints below, so that when the sculpture changes its
  // own line has gone from the strip before theirs arrive.
  const newPlayer =
    options.results === true &&
    onboarding !== null &&
    needsSolveHint(onboarding, remembered, Boolean(options.submission));
  let lamp = NO_LAMP;
  if (options.warmup) lamp = runLamp(puzzle, store, scene, 'warmup', false, null);
  else if (options.results && !options.own && !options.submission) {
    // Counted for this post's puzzle, so each day's puzzle has its own few hints.
    const budget = createHintBudget(`${dayCredit?.post ?? 0}:${puzzle.id}`, deviceHintStore());
    lamp = runLamp(puzzle, store, scene, 'day', newPlayer, budget);
  }

  // Hints: the warm-up has its own run of them; a real puzzle has one, for a
  // player who has not yet seen it and has not already submitted.
  let stopHints = (): void => {};
  if (options.warmup) stopHints = runWarmupHints(puzzle, store, scene, lamp);
  else if (newPlayer) stopHints = runSolveHint(puzzle, store);

  const removeHud = createHud(puzzle, store, {
    submission: options.submission ?? null,
    submitBlocked: options.submitBlocked ?? null,
    submit: async (blocks) => {
      const outcome = await submitSculpture(blocks);
      if (outcome.ok) {
        journey.submitted(outcome.submission.stars);
        // Submitted: any hint about submitting has done its work, and there is nothing left to be stuck on.
        lamp.stop();
        lamp = NO_LAMP;
        stopHints();
        stopHints = (): void => {};
        // Remembered with the day's puzzle, so coming back to it later shows it as submitted.
        if (onDay && day) day.options = { ...day.options, submission: outcome.submission };
      }
      return outcome;
    },
    openResult: options.results ? openCard : null,
    // Nothing to submit in the warm-up, on a puzzle being made, or on a puzzle the player made.
    practice: options.warmup === true || free || options.own === true,
    free,
    resultsWithoutSubmission: options.own === true,
  });
  attachInput(canvas, puzzle, store, scene);

  // "How to play" replays the warm-up. It is offered on the day's puzzle
  // only, and not while someone else's sculpture is on the board.
  const showHow = (): void => {
    howButton.hidden = !options.results || store.getState().viewing;
  };
  const stopHow = store.subscribe(showHow);
  showHow();

  game = {
    store,
    scene,
    stop: () => {
      journey.stop();
      lamp.stop();
      stopHints();
      stopSounds();
      stopMaker();
      stopHow();
      howButton.hidden = true;
      removeHud();
      stopped = true;
      cards?.gallery.dispose();
      cards?.card.dispose();
      scene.dispose();
      canvas.remove();
    },
  };
  setLoadState('ready');
  // A player who already submitted comes back to their result.
  if (options.results && options.submission) openCard();
  // Everything else is fetched once this board has had its first frame, so it never holds that frame back.
  else requestAnimationFrame(() => window.setTimeout(fetchLaterAhead, LATER_DELAY_MS));
};


/**
 * Loads the puzzle for the post this page runs in. A failed request or a
 * malformed response shows an error with Retry; there is no bundled fallback,
 * so a broken round trip is always visible. `asked` is a request already on
 * its way: the page's first script sends one before this file has arrived.
 */
async function loadPostPuzzle(asked?: Promise<Response>): Promise<void> {
  setLoadState('loading');
  try {
    const response = await (asked ?? fetch(PUZZLE_URL));
    if (response.status === 404) {
      // The server knows this post and has no puzzle for it.
      setLoadState('missing');
      return;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body: unknown = await response.json();
    const parsed = parsePuzzleResponse(body);
    if (!parsed) throw new Error('Response is not a valid puzzle');
    const { puzzle, submission, canSubmit } = parsed;
    onboarding = parsed.onboarding;
    dayCredit = { post: parsed.post, maker: parsed.maker };
    communityBar.setStatus(parsed.community);
    // This device's own setting wins; otherwise the server's, which follows a player between devices.
    if (rememberedMute() === null) setMuted(parsed.muted, false);
    day = {
      puzzle,
      options: {
        // A returning player gets their submitted sculpture back on the board.
        blocks: submission?.sculpture ?? [],
        submission,
        // The maker of this puzzle can look at its results but is never ranked on it.
        submitBlocked: parsed.yours ? OWN_NOTE : canSubmit ? null : 'Log in to submit',
        results: true,
        own: parsed.yours,
      },
    };
    // A player neither the server nor this device has seen before starts with the warm-up.
    // Not the maker of this puzzle, who plainly knows how to play.
    if (!parsed.yours && needsWarmup(parsed.onboarding, remembered, submission !== null)) startWarmup();
    else startGame(day.puzzle, day.options);
  } catch (error) {
    game?.stop();
    game = null;
    console.error(`Could not load ${PUZZLE_URL}:`, error);
    setLoadState('error');
  }
}

/**
 * Starts the game. `asked` is the request for the post's puzzle that the
 * page's first script has already sent.
 */
export const start = (asked: Promise<Response>): void => {
  // Retry asks afresh. The first script's own Retry, for a failed download, is replaced by this one.
  retryButton.onclick = () => void loadPostPuzzle();
  void loadPostPuzzle(asked);
};

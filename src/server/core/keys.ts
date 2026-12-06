// Every Redis key the app uses, in one place.

import type { Tier } from '../../shared/puzzle';

export const KEYS = {
  /**
   * String, a whole number: how many posts this installation has created.
   * It is the N in "Twin Shadows #N".
   */
  postCounter: 'posts:created',

  /**
   * String, a whole number: how many posts have been given a puzzle of this
   * tier. The next post of that tier takes the following one, wrapping at the
   * end of the tier.
   */
  tierCounter: (tier: Tier): string => `posts:tier:${tier}`,

  /**
   * String, a whole number: how many daily posts have been created. A daily
   * post stores the value it got here, and streaks count those values.
   */
  dailyCounter: 'posts:daily',

  /**
   * String, JSON: everything fixed about one post: its number, whether it is
   * a daily post, its date and its own copy of the puzzle. Routes read the
   * puzzle from here, never from the queue file.
   */
  post: (postId: string): string => `post:${postId}`,

  /**
   * Hash, UTC date (YYYY-MM-DD) -> the id of that date's daily post. Holds
   * 'pending:<milliseconds>' while a run is creating the post.
   */
  postDates: 'posts:by-date',

  /**
   * Hash, '<date>|<stale claim>' -> milliseconds: which run took over a claim
   * that was left pending. One field per stale claim, so only one run can.
   */
  takeovers: 'posts:takeovers',

  /** Hash, user id -> JSON: each player's one counted submission for a post. */
  submissions: (postId: string): string => `post:${postId}:submissions`,

  /**
   * Sorted set, member user id: a post's leaderboard. The score is the block
   * count with the submission time as tie-break, so fewer blocks come first
   * and, among equal counts, earlier submissions come first.
   */
  leaderboard: (postId: string): string => `post:${postId}:leaderboard`,

  /** Hash, block count -> how many players submitted that many blocks for a post. */
  blockCounts: (postId: string): string => `post:${postId}:block-counts`,

  /**
   * Hash, '<block count>:<short hash of a sculpture>' -> how many players
   * submitted exactly that sculpture. One read gives all the gallery sorts by.
   */
  sculptures: (postId: string): string => `post:${postId}:sculptures`,

  /**
   * Hash, short hash of a sculpture -> JSON: the sculpture itself and the
   * first player to submit it. Written once per distinct sculpture.
   */
  gallery: (postId: string): string => `post:${postId}:gallery`,

  /**
   * Hash, '<step>:<user id>' -> '1': which of a player's submission has
   * already been added to the leaderboard, the block-count tally and the
   * sculpture counts. Each step is claimed here first, so it happens once.
   */
  counted: (postId: string): string => `post:${postId}:counted`,

  /**
   * Hash, user id -> JSON: each player's current streak, best streak, last
   * daily post counted and the streak flair they have been given.
   */
  streaks: 'streaks',

  /**
   * Hash, user id -> the id of the comment that shared the player's result
   * for a post. Holds 'pending' while the comment is being posted. A player
   * with a field here has used their one share for that post.
   */
  shares: (postId: string): string => `post:${postId}:shares`,

  /**
   * Hash, post id -> the id of the post's one pinned comment, written by the
   * app, which players' shared results are replies to. Holds 'pending:<ms>'
   * while that comment is being made.
   */
  resultsThreads: 'posts:results-threads',

  /**
   * Hash, user id -> 'joined', 'dismissed' or 'visited': the player's answer
   * to the "Join the community" prompt. 'visited' is a player sent to the
   * community's page to join there, when Reddit would not let the app do it.
   * A player with an answer is never asked again.
   */
  joinPrompt: 'prompts:join',

  /**
   * Hash, user id -> JSON: what a first-time player has been through. Holds
   * how the warm-up ended ('finished' or 'skipped') and whether the
   * first-solve hint has been seen. A player with no field is brand new.
   */
  onboarding: 'onboarding',

  /** Hash, user id -> JSON: a player's settings. So far, whether sound is off. */
  prefs: 'prefs',

  /**
   * Hash, user id -> '1': every player who has submitted a solution to a
   * daily post. Only they may make a puzzle.
   */
  dailySolvers: 'daily-solvers',

  /** String, a whole number: how many puzzles players have sent. Gives each its id, "cp-N". */
  communityCounter: 'community:created',

  /**
   * Hash, puzzle id -> JSON: every puzzle a player has sent that waits for a
   * moderator. Holds the two silhouettes, par, the maker, when it was sent,
   * and the maker's own sculpture, which is private and never sent to a client.
   */
  communityPending: 'community:pending',

  /** Sorted set, member puzzle id, score the time it was sent: the pending puzzles, oldest first. */
  communityPendingOrder: 'community:pending:order',

  /** Hash, user id -> puzzle id: the one puzzle each maker has waiting. A field here means their slot is taken. */
  communityPendingByMaker: 'community:pending:by-maker',

  /** Hash, puzzle id -> JSON: approved puzzles not yet used for a post. Same record as a pending one. */
  communityApproved: 'community:approved',

  /** Sorted set, member puzzle id, score the time it was approved: the community queue, oldest first. */
  communityApprovedOrder: 'community:approved:order',

  /**
   * Hash, a puzzle's lookalike key -> puzzle id: every community puzzle that
   * is pending, approved or already used, so the same one (or its mirror, or
   * its two shadows swapped) is not accepted twice. A rejected puzzle's key is removed.
   */
  communityKeys: 'community:keys',

  /** Hash, user id -> JSON list of times: when each maker sent a puzzle in the last seven days. */
  communitySent: 'community:sent',

  /**
   * Hash, user id -> JSON: what became of the last puzzle each maker sent.
   * Holds the puzzle's id and its status: 'waiting', 'approved', 'used' (with
   * the UTC date of the post that used it) or 'rejected'. Never a reason.
   */
  communityLast: 'community:last',

  /**
   * Hash, a daily post's place in the daily sequence -> the user id of the
   * player who made its puzzle. The maker cannot submit that day, so their
   * streak is carried across it instead of broken.
   */
  dailyMakers: 'community:daily-makers',
} as const;

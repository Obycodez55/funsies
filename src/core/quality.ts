/**
 * Decides how often to draw and how fine a picture, from nothing but the times at
 * which the browser offers a turn. It knows no graphics, so it can be tried out
 * against made-up machines.
 */

export interface Rung {
  /** Most frames a second. */
  rate: number;
  /** Smoothing of edges: looks at each pixel this many times. */
  samples: number;
  /** Share of the full sharpness. */
  share: number;
  bloom: boolean;
  /** Most drawn pixels to one CSS pixel, however dense the screen. */
  densest?: number;
}

/** Only for machines that are nowhere near, such as one drawing without a graphics card. */
const LAST_RESORT: Rung = { rate: 30, samples: 0, share: 1, bloom: false, densest: 0.45 };

/**
 * What to give up, in order. Smooth edges go before sharpness: on a dense screen
 * they are hard to miss, and they cost as much as everything else in the pixel.
 * Shadows stay: turning them off would mean preparing every material again, which
 * is the very freeze this avoids.
 */
const LADDER: readonly Rung[] = [
  { rate: 60, samples: 4, share: 1, bloom: true },
  { rate: 60, samples: 2, share: 1, bloom: true },
  { rate: 60, samples: 0, share: 1, bloom: true },
  { rate: 60, samples: 0, share: 0.85, bloom: true },
  { rate: 60, samples: 0, share: 0.72, bloom: true },
  { rate: 60, samples: 0, share: 0.6, bloom: true },
  { rate: 30, samples: 0, share: 0.6, bloom: true },
  LAST_RESORT,
];

/** In the hand a steady 30 with a fine picture beats a soft, hot 60, so the rate goes first. */
const LADDER_IN_HAND: readonly Rung[] = [
  { rate: 60, samples: 4, share: 1, bloom: true },
  { rate: 30, samples: 4, share: 1, bloom: true },
  { rate: 30, samples: 2, share: 1, bloom: true },
  { rate: 30, samples: 0, share: 1, bloom: true },
  { rate: 30, samples: 0, share: 0.85, bloom: true },
  { rate: 30, samples: 0, share: 0.7, bloom: true },
  { rate: 30, samples: 0, share: 0.55, bloom: false },
  LAST_RESORT,
];

/** Frames are judged this many seconds at a time, so one hitch isn't a slow machine. */
const WATCH_SECONDS = 1.5;
/** Frames taking this many times as long as they should, on average, are too slow. */
const BEHIND = 1.15;
/** And this is as good as on time. */
const ON_TIME = 1.1;
/** The most any one frame counts for, in frames and in seconds. */
const HITCH = 4;
const HITCH_SECONDS = 0.4;
/** A turn this much of the way to the next frame is near enough to it. */
const EARLY = 0.8;
/** Frames this slow mean a long way to go, so don't take it one step at a time. */
const CRAWLING_SECONDS = 0.1;
const SURE = 2;
/** Steady for this long, try one step finer again. Each time that fails, wait longer. */
const RETRY_SECONDS = 4;
const CRAWLED_RETRY_SECONDS = 30;
const LONGEST_RETRY_SECONDS = 300;
/** A step up that has held for this long wasn't a mistake. */
const HELD_SECONDS = 30;
/** To hear the browser's own clock, draw nothing for this many turns, and go by the last three. */
const LISTEN_TURNS = 5;
const SETTLE_TURNS = 2;
/** What was heard is good for this long. */
const HEARD_SECONDS = 20;
/** No browser's clock is slower than this. If it seems so, something else is in the way. */
const SLOWEST_TURN = 0.055;
/** Give up this many steps for nothing, and the picture isn't what is slow. */
const FOR_NOTHING = 3;
const HELPS = 0.93;
/** Then leave it alone for this long. Each time it happens again, for longer. */
const LEAVE_SECONDS = 60;

export const createQuality = (touch: boolean, software: boolean, changed: () => void) => {
  const ladder = touch ? LADDER_IN_HAND : LADDER;
  const bottom = ladder.length - 1;
  /** As far down as it goes a step at a time. In the hand the last resort looks too poor for that. */
  const floor = touch ? bottom - 1 : bottom;
  let at = software ? bottom : 0;
  let pace = 60;

  let lastTurn = 0;
  let lastDrawn = 0;
  /** This frame says nothing about how fast the machine is. */
  let excused = true;

  /**
   * Seconds between turns when nothing is drawn, if they are few. An iPhone saving
   * power runs every page at 30 a second, and so may a laptop. Then no picture,
   * however poor, would come any faster.
   */
  let turnSeconds = 0;
  let heardAt = -Infinity;
  let listening: { turns: number[]; took: number; crawling: boolean } | null = null;
  let quickTurns = 0;
  /** The benefit of the doubt has been given, and it hasn't been on time since. */
  let doubted = false;

  /** What the frames being watched came to: in seconds, in frames' worth of time, and how many. */
  const watched = { seconds: 0, worth: 0, frames: 0, crawling: 0 };
  let steady = 0;
  let retryAfter = RETRY_SECONDS;
  let sinceRaised = Infinity;
  /** Where the latest run of steps down began, and how long a frame took there. */
  let descent: { from: number; steps: number; took: number; due: number } | null = null;
  let leaveUntil = -Infinity;
  let leaveFor = LEAVE_SECONDS;

  /** Seconds from one frame to the next, if nothing gets in the way. */
  const wanted = (rung: number): number => 1 / Math.min(pace, ladder[rung]!.rate);
  /** The same, given how often the browser offers a turn. */
  const due = (rung: number): number => turnSeconds > 0
    ? Math.max(wanted(rung), Math.ceil((EARLY * wanted(rung)) / turnSeconds) * turnSeconds)
    : wanted(rung);

  const watchAfresh = (): void => {
    watched.seconds = watched.worth = watched.frames = watched.crawling = 0;
  };

  const goTo = (rung: number): void => {
    at = rung;
    steady = 0;
    excused = true;
    watchAfresh();
    changed();
  };

  const stepDown = (now: number, took: number): void => {
    if (sinceRaised < HELD_SECONDS) retryAfter = Math.min(retryAfter * 3, LONGEST_RETRY_SECONDS);
    sinceRaised = Infinity;
    if (!descent || descent.due !== due(at) || took < descent.took * HELPS) descent = { from: at, steps: 0, took, due: due(at) };
    else if (descent.steps >= FOR_NOTHING) {
      // None of that helped, so give it all back.
      leaveUntil = now + leaveFor;
      leaveFor = Math.min(leaveFor * 2, LONGEST_RETRY_SECONDS);
      const { from } = descent;
      descent = null;
      goTo(from);
      return;
    }
    let next = at + 1;
    // No use settling for a rate it doesn't reach anyway.
    if (next < floor && ladder[next]!.rate < ladder[at]!.rate && due(next) < due(at) * ON_TIME) next++;
    if (next > floor) return;
    descent.steps++;
    goTo(next);
  };

  const judge = (dt: number, now: number): void => {
    watched.seconds += Math.min(dt, HITCH_SECONDS);
    watched.worth += Math.min(dt / due(at), HITCH);
    watched.frames++;
    if (dt > CRAWLING_SECONDS) watched.crawling++;
    sinceRaised += dt;
    if (sinceRaised > HELD_SECONDS && sinceRaised < 1e6) {
      retryAfter = RETRY_SECONDS;
      sinceRaised = Infinity;
    }
    // In doubt, a few more like that are enough to be sure.
    if (watched.seconds < WATCH_SECONDS && !(doubted && watched.crawling >= SURE)) return;

    const { seconds, worth, frames, crawling } = watched;
    watchAfresh();
    const lateness = worth / frames;
    if (lateness > BEHIND) {
      steady = 0;
      if (crawling > frames / 2) {
        // The way back up is long, so make sure of this every time.
        if (at !== bottom) listening = { turns: [], took: seconds / frames, crawling: true };
      } else if (now > leaveUntil && at < floor) {
        // Before giving anything up, make sure it is the drawing that is slow.
        if (now - heardAt > HEARD_SECONDS) listening = { turns: [], took: seconds / frames, crawling: false };
        else stepDown(now, seconds / frames);
      }
      return;
    }
    descent = null;
    doubted = false;
    steady = lateness < ON_TIME ? steady + seconds : 0;
    if (software || at === 0 || steady < retryAfter) return;
    // While nothing asks for a faster rate, there is no telling whether it would hold.
    if (ladder[at - 1]!.rate > ladder[at]!.rate && due(at - 1) * ON_TIME > due(at)) return;
    sinceRaised = 0;
    goTo(at - 1);
  };

  /** Nothing drawn for a few turns: how soon does the next one come? */
  const listen = (turn: number, now: number): void => {
    const { turns, took, crawling } = listening!;
    turns.push(turn);
    if (turns.length < LISTEN_TURNS) return;
    const [, middle, longest] = turns.slice(SETTLE_TURNS).sort((a, b) => a - b) as [number, number, number];
    listening = null;
    // Slow with nothing drawn too: the page is busy, or the browser is holding it back.
    // Or it was until a moment ago, though that could be the last frame still being drawn, so only once.
    const still = longest >= SLOWEST_TURN;
    if (still || (crawling && !doubted && turns[0]! >= SLOWEST_TURN)) {
      if (!still) doubted = true;
      excused = true;
      return watchAfresh();
    }
    if (crawling) {
      retryAfter = Math.min(Math.max(retryAfter * 3, CRAWLED_RETRY_SECONDS), LONGEST_RETRY_SECONDS);
      sinceRaised = Infinity;
      descent = null;
      return goTo(bottom);
    }
    heardAt = now;
    quickTurns = 0;
    turnSeconds = middle * ladder[0]!.rate > ON_TIME ? middle : 0;
    excused = true;
    watchAfresh();
    if (took / due(at) > BEHIND) stepDown(now, took);
  };

  return {
    get rung(): Rung {
      return ladder[at]!;
    },
    /** As plain as it gets: spend nothing on looks. */
    get lastResort(): boolean {
      return at === bottom;
    },

    /** Most frames to draw a second. */
    setPace(fps: number): void {
      if (fps === pace) return;
      pace = fps;
      excused = true;
    },

    /** Time spent hidden isn't a slow frame. */
    pause(): void {
      lastTurn = lastDrawn = 0;
      listening = null;
      excused = true;
      watchAfresh();
    },

    /**
     * The browser offers a turn. Answers with the seconds since the last frame, or
     * null to sit this one out. `busy`: something else holds frames up just now.
     */
    turn(now: number, busy: boolean): number | null {
      const turn = lastTurn === 0 ? 0 : now - lastTurn;
      lastTurn = now;
      if (busy) listening = null;
      if (listening) {
        listen(turn, now);
        if (listening) return null;
      } else if (turnSeconds > 0) {
        quickTurns = turn > 0 && turn < turnSeconds * 0.7 ? quickTurns + 1 : 0;
        if (quickTurns > 2) turnSeconds = 0;
      }
      if (lastDrawn !== 0 && now - lastDrawn < EARLY * wanted(at)) return null;
      const dt = lastDrawn === 0 ? 0 : now - lastDrawn;
      lastDrawn = now;
      if (excused) excused = false;
      else if (dt > 0 && pace >= 30 && !busy) judge(dt, now);
      return dt;
    },
  };
};

export type Quality = ReturnType<typeof createQuality>;

// Units follow the classic Tomb Raider convention: one sector is 1024 units
// wide, one "click" of height is 256 units, and the logic runs at 30 ticks/s.
// Speeds are therefore units per tick. +y is up.
export const TICK_RATE = 30;
export const SECTOR = 1024;
export const CLICK = 256;

export const RADIUS = 100;
export const HEIGHT = 762;
/** Distance from the feet to the hands when hanging from a ledge. */
export const HANG = 700;

/** Height difference that is walked over without climbing. */
export const STEP = 384;
/** How far below a ledge the feet may be and still land on it. */
export const AIR_STEP = 64;

export const GRAVITY = 6;
/** Beyond this speed gravity drops to 1, as in the original. */
export const FAST_FALL = 128;

export const WALK_SPEED = 18;
export const RUN_SPEED = 53;
/** Fastest turn in degrees per tick, by movement. */
export const TURN = { stand: 6, walk: 3, run: 5 } as const;
export const RUN_ACCEL = 8;
export const BACKSTEP_SPEED = 11;
export const SIDESTEP_SPEED = 11;

/** A running jump needs this many ticks of running first (under half a second). */
export const RUNUP_TICKS = 14;
/** Ticks per stride; take-off is only possible in the first part of a stride. */
export const STRIDE = 11;
export const TAKEOFF_WINDOW = 5;

export const JUMP = {
  run: { up: 108, forward: 80 },
  stand: { up: 100, forward: 53 },
  side: { up: 94, forward: 40 },
  back: { up: 94, forward: 40 },
  up: { up: 82, forward: 0 },
} as const;

/** Highest ledge reachable by jumping straight up (7 clicks and a little). */
export const MAX_JUMP_GRAB = 7 * CLICK + 64;

export const DAMAGE_SPEED = 140;
export const DEATH_SPEED = 156;
export const MAX_HEALTH = 1000;

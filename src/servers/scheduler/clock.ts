/**
 * The time boundary for the scheduler. Abstracting "what time is it" behind an
 * interface is what makes the scheduler's behaviour deterministically testable:
 * tests advance a {@link ManualClock} instead of sleeping.
 */
export interface Clock {
  /** Current time in epoch milliseconds. */
  now(): number;
}

/** A {@link Clock} reading the real system time. */
export class SystemClock implements Clock {
  now(): number {
    return Date.now();
  }
}

/** A {@link Clock} whose time is set explicitly; for tests and demos. */
export class ManualClock implements Clock {
  private current: number;

  constructor(startMs = 0) {
    this.current = startMs;
  }

  now(): number {
    return this.current;
  }

  /** Set the absolute time. */
  set(ms: number): void {
    this.current = ms;
  }

  /** Advance the clock by a delta (ms). Returns the new time. */
  advance(deltaMs: number): number {
    this.current += deltaMs;
    return this.current;
  }
}

import type { Clock } from './clock.js';

export type ReminderStatus = 'pending' | 'due' | 'cancelled';

export interface Reminder {
  id: string;
  message: string;
  /** Absolute fire time in epoch ms. */
  dueAt: number;
  status: ReminderStatus;
  createdAt: number;
}

/**
 * An in-memory store of reminders driven by an injectable {@link Clock}. There
 * is no real timer/setTimeout — "due" is computed by comparing `dueAt` to the
 * clock's current time whenever the store is queried. This keeps the whole
 * thing pure and deterministic: a test advances the clock and lists due items.
 */
export class ReminderStore {
  private readonly reminders = new Map<string, Reminder>();
  private seq = 0;

  constructor(private readonly clock: Clock) {}

  /** Create a reminder firing `delayMs` from now. */
  create(message: string, delayMs: number): Reminder {
    if (!Number.isFinite(delayMs) || delayMs < 0) {
      throw new Error('delayMs must be a non-negative finite number.');
    }
    const now = this.clock.now();
    const id = `rem_${(++this.seq).toString(36)}`;
    const reminder: Reminder = {
      id,
      message,
      dueAt: now + delayMs,
      status: 'pending',
      createdAt: now,
    };
    this.reminders.set(id, reminder);
    return this.withComputedStatus(reminder);
  }

  /** Get a single reminder with its status computed against the current time. */
  get(id: string): Reminder | undefined {
    const r = this.reminders.get(id);
    return r ? this.withComputedStatus(r) : undefined;
  }

  /**
   * List reminders (status computed against the current time), newest first.
   * Optionally filter to a single status.
   */
  list(filter?: ReminderStatus): Reminder[] {
    const now = this.clock.now();
    return [...this.reminders.values()]
      .map((r) => this.computeStatus(r, now))
      .filter((r) => (filter ? r.status === filter : true))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * Cancel a pending reminder. Returns the cancelled reminder, or undefined if
   * it does not exist. Throws if it already fired (became due) or was cancelled.
   */
  cancel(id: string): Reminder | undefined {
    const stored = this.reminders.get(id);
    if (!stored) return undefined;
    const current = this.withComputedStatus(stored);
    if (current.status === 'cancelled') {
      throw new Error(`Reminder ${id} is already cancelled.`);
    }
    if (current.status === 'due') {
      throw new Error(`Reminder ${id} has already fired and cannot be cancelled.`);
    }
    stored.status = 'cancelled';
    return { ...stored };
  }

  private withComputedStatus(r: Reminder): Reminder {
    return this.computeStatus(r, this.clock.now());
  }

  private computeStatus(r: Reminder, now: number): Reminder {
    if (r.status === 'cancelled') return { ...r };
    const status: ReminderStatus = now >= r.dueAt ? 'due' : 'pending';
    return { ...r, status };
  }
}

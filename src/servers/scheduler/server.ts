import { z } from 'zod';
import {
  ToolkitServer,
  defineTool,
  errorResult,
  jsonResult,
} from '../../core/index.js';
import { SystemClock, type Clock } from './clock.js';
import { ReminderStore } from './store.js';

export interface SchedulerOptions {
  /** Injected clock. Tests pass a ManualClock; production uses SystemClock. */
  clock?: Clock;
}

/**
 * Build a {@link ToolkitServer} exposing simple in-memory reminders:
 *
 * - `create_reminder` — schedule a message `delaySeconds` from now
 * - `list_reminders`  — list reminders, optionally filtered by status
 * - `cancel_reminder` — cancel a still-pending reminder
 *
 * Time is supplied by an injected {@link Clock}, so reminder due-ness is
 * deterministic and the tests never sleep.
 */
export function createSchedulerServer(options: SchedulerOptions = {}): ToolkitServer {
  const clock = options.clock ?? new SystemClock();
  const store = new ReminderStore(clock);

  const createReminder = defineTool({
    name: 'create_reminder',
    description: 'Create an in-memory reminder that becomes due after a delay.',
    schema: z.object({
      message: z.string().min(1).describe('Reminder text.'),
      delaySeconds: z
        .number()
        .min(0)
        .describe('How many seconds from now the reminder becomes due.'),
    }),
    execute({ message, delaySeconds }) {
      const reminder = store.create(message, Math.round(delaySeconds * 1000));
      return jsonResult({ created: reminder });
    },
  });

  const listReminders = defineTool({
    name: 'list_reminders',
    description:
      'List reminders. Status (pending/due/cancelled) is computed against the current time.',
    schema: z.object({
      status: z
        .enum(['pending', 'due', 'cancelled'])
        .optional()
        .describe('Optional status filter.'),
    }),
    execute({ status }) {
      const reminders = store.list(status);
      return jsonResult({ count: reminders.length, reminders });
    },
  });

  const cancelReminder = defineTool({
    name: 'cancel_reminder',
    description: 'Cancel a pending reminder by id. Already-fired reminders cannot be cancelled.',
    schema: z.object({
      id: z.string().min(1).describe('Reminder id returned by create_reminder.'),
    }),
    execute({ id }) {
      const cancelled = store.cancel(id);
      if (!cancelled) {
        return errorResult(`No such reminder: ${id}`);
      }
      return jsonResult({ cancelled });
    },
  });

  return new ToolkitServer({
    name: 'scheduler',
    version: '0.1.0',
    tools: [createReminder, listReminders, cancelReminder],
  });
}

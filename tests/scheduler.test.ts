import { describe, it, expect } from 'vitest';
import {
  createSchedulerServer,
  ManualClock,
} from '../src/servers/scheduler/index.js';

function parse(text: string): any {
  return JSON.parse(text);
}

describe('scheduler server (deterministic clock)', () => {
  it('creates a pending reminder and lists it', async () => {
    const clock = new ManualClock(1000);
    const server = createSchedulerServer({ clock });
    const created = parse(
      (await server.callTool('create_reminder', { message: 'standup', delaySeconds: 60 }))
        .content[0]!.text,
    ).created;
    expect(created.status).toBe('pending');
    expect(created.dueAt).toBe(1000 + 60_000);

    const list = parse((await server.callTool('list_reminders', {})).content[0]!.text);
    expect(list.count).toBe(1);
    expect(list.reminders[0].status).toBe('pending');
  });

  it('becomes due once the clock advances past dueAt', async () => {
    const clock = new ManualClock(0);
    const server = createSchedulerServer({ clock });
    await server.callTool('create_reminder', { message: 'ping', delaySeconds: 30 });

    let due = parse((await server.callTool('list_reminders', { status: 'due' })).content[0]!.text);
    expect(due.count).toBe(0);

    clock.advance(30_000);
    due = parse((await server.callTool('list_reminders', { status: 'due' })).content[0]!.text);
    expect(due.count).toBe(1);
    expect(due.reminders[0].message).toBe('ping');
  });

  it('cancels a pending reminder', async () => {
    const clock = new ManualClock(0);
    const server = createSchedulerServer({ clock });
    const created = parse(
      (await server.callTool('create_reminder', { message: 'todo', delaySeconds: 100 }))
        .content[0]!.text,
    ).created;

    const cancel = parse(
      (await server.callTool('cancel_reminder', { id: created.id })).content[0]!.text,
    );
    expect(cancel.cancelled.status).toBe('cancelled');

    const list = parse((await server.callTool('list_reminders', {})).content[0]!.text);
    expect(list.reminders[0].status).toBe('cancelled');
  });

  it('cannot cancel an already-fired reminder', async () => {
    const clock = new ManualClock(0);
    const server = createSchedulerServer({ clock });
    const created = parse(
      (await server.callTool('create_reminder', { message: 'late', delaySeconds: 10 }))
        .content[0]!.text,
    ).created;
    clock.advance(10_000);
    const res = await server.callTool('cancel_reminder', { id: created.id });
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/already fired/);
  });

  it('errors when cancelling an unknown reminder', async () => {
    const server = createSchedulerServer({ clock: new ManualClock(0) });
    const res = await server.callTool('cancel_reminder', { id: 'rem_nope' });
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/No such reminder/);
  });

  it('filters list by status', async () => {
    const clock = new ManualClock(0);
    const server = createSchedulerServer({ clock });
    await server.callTool('create_reminder', { message: 'a', delaySeconds: 10 });
    await server.callTool('create_reminder', { message: 'b', delaySeconds: 1000 });
    clock.advance(10_000);
    const pending = parse(
      (await server.callTool('list_reminders', { status: 'pending' })).content[0]!.text,
    );
    expect(pending.count).toBe(1);
    expect(pending.reminders[0].message).toBe('b');
  });

  it('rejects a negative delay via schema validation', async () => {
    const server = createSchedulerServer({ clock: new ManualClock(0) });
    const res = await server.callTool('create_reminder', { message: 'x', delaySeconds: -5 });
    expect(res.isError).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { Semaphore } from './semaphore.js';

describe('Semaphore', () => {
  it('never exceeds the limit, even when new callers arrive during handoff', async () => {
    const sem = new Semaphore(3);
    let active = 0;
    let peak = 0;
    const task = () =>
      sem.run(async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, Math.random() * 5));
        active--;
      });
    const all: Promise<void>[] = [];
    for (let i = 0; i < 30; i++) {
      all.push(task());
      if (i % 5 === 0) await new Promise((r) => setTimeout(r, 1));
    }
    await Promise.all(all);
    expect(peak).toBe(3);
    expect(sem.inUse).toBe(0);
  });

  it('releases the slot when the task throws', async () => {
    const sem = new Semaphore(1);
    await expect(sem.run(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(sem.run(async () => 42)).resolves.toBe(42);
  });
});

import cron, { type ScheduledTask } from 'node-cron';
import type { JobStatusDto } from '../../shared/types.js';
import { sanitizeDetail } from '../lib/errors.js';
import type { Clock } from '../lib/time.js';
import type { Logger } from '../logger.js';

interface Job {
  name: string;
  schedule: string;
  fn: () => Promise<void> | void;
  running: boolean;
  lastStartedAt: number | null;
  lastFinishedAt: number | null;
  lastDurationMs: number | null;
  lastError: string | null;
  task: ScheduledTask | null;
  current: Promise<void> | null;
}

/**
 * In-process job runner on top of node-cron (ROADMAP §2.3).
 * Each job has a reentrancy guard: a tick is skipped while the previous run is still going.
 * Errors are logged and never crash the process.
 */
export class JobRunner {
  private readonly jobs = new Map<string, Job>();
  private started = false;

  constructor(
    private readonly log: Logger,
    private readonly clock: Clock,
  ) {}

  register(name: string, schedule: string, fn: () => Promise<void> | void) {
    if (!cron.validate(schedule)) throw new Error(`Invalid cron expression for job ${name}`);
    this.jobs.set(name, {
      name,
      schedule,
      fn,
      running: false,
      lastStartedAt: null,
      lastFinishedAt: null,
      lastDurationMs: null,
      lastError: null,
      task: null,
      current: null,
    });
  }

  start() {
    if (this.started) return;
    this.started = true;
    for (const job of this.jobs.values()) {
      job.task = cron.schedule(
        job.schedule,
        () => {
          void this.runNow(job.name);
        },
        { name: job.name, timezone: 'Etc/UTC' },
      );
    }
  }

  /** Runs a job immediately unless it is already running. Resolves when it finishes. */
  async runNow(name: string): Promise<'ran' | 'skipped'> {
    const job = this.jobs.get(name);
    if (!job) throw new Error(`Unknown job ${name}`);
    if (job.running) {
      this.log.debug({ job: name }, 'job still running, tick skipped');
      return 'skipped';
    }
    job.running = true;
    const started = this.clock.now();
    job.lastStartedAt = started;
    job.current = (async () => {
      try {
        await job.fn();
        job.lastError = null;
      } catch (err) {
        job.lastError = sanitizeDetail(err, 300);
        this.log.error({ job: name, err: { message: job.lastError } }, 'job failed');
      } finally {
        job.running = false;
        job.lastFinishedAt = this.clock.now();
        job.lastDurationMs = job.lastFinishedAt - started;
        job.current = null;
      }
    })();
    await job.current;
    return 'ran';
  }

  /** Stops scheduling and waits (up to timeoutMs) for running jobs to finish. */
  async stop(timeoutMs = 10_000) {
    for (const job of this.jobs.values()) {
      await job.task?.stop();
      await job.task?.destroy();
      job.task = null;
    }
    this.started = false;
    const running = [...this.jobs.values()].map((j) => j.current).filter(Boolean);
    if (running.length) {
      await Promise.race([Promise.allSettled(running), new Promise((r) => setTimeout(r, timeoutMs))]);
    }
  }

  status(): JobStatusDto[] {
    return [...this.jobs.values()].map((j) => ({
      name: j.name,
      schedule: j.schedule,
      running: j.running,
      lastStartedAt: j.lastStartedAt,
      lastFinishedAt: j.lastFinishedAt,
      lastDurationMs: j.lastDurationMs,
      lastError: j.lastError,
    }));
  }
}

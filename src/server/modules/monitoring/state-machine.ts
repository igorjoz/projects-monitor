// Pure monitor status state machine (ROADMAP §8.5). No I/O; the service applies the effects.
import {
  CONFIRMATION_RECHECK_MS,
  DEGRADED_SLOW_STREAK,
  type ErrorKind,
  type StoredMonitorStatus,
} from '../../../shared/constants.js';
import type { CheckResult } from './checker.js';

export interface SmState {
  status: StoredMonitorStatus;
  consecutiveFailures: number;
  consecutiveSlow: number;
  firstFailureAt: number | null;
  lastFailureKind: ErrorKind | null;
  /** Non-null while an incident is open (status `down`). */
  openIncidentId: number | null;
}

export interface SmConfig {
  failureThreshold: number;
  checkIntervalMs: number;
}

export type SmEffect =
  | {
      type: 'openIncident';
      startedAt: number;
      confirmedAt: number;
      causeKind: ErrorKind;
      causeHttpStatus: number | null;
      causeDetail: string | null;
      failedCheckCount: number;
    }
  | { type: 'updateIncident'; lastErrorKind: ErrorKind }
  | { type: 'resolveIncident'; resolvedAt: number };

export interface SmResult {
  state: SmState;
  nextCheckAt: number;
  statusChanged: boolean;
  effects: SmEffect[];
}

export function nextState(prev: SmState, check: CheckResult, cfg: SmConfig): SmResult {
  const effects: SmEffect[] = [];
  const state: SmState = { ...prev };
  let nextCheckAt = check.checkedAt + cfg.checkIntervalMs;
  const isDown = prev.status === 'down' && prev.openIncidentId !== null;

  if (check.outcome === 'fail') {
    state.consecutiveFailures = prev.consecutiveFailures + 1;
    state.firstFailureAt = prev.firstFailureAt ?? check.checkedAt;
    state.lastFailureKind = check.errorKind ?? 'unknown';
    if (isDown) {
      effects.push({ type: 'updateIncident', lastErrorKind: state.lastFailureKind });
    } else if (state.consecutiveFailures >= cfg.failureThreshold) {
      state.status = 'down';
      state.consecutiveSlow = 0;
      effects.push({
        type: 'openIncident',
        startedAt: state.firstFailureAt,
        confirmedAt: check.checkedAt,
        causeKind: state.lastFailureKind,
        causeHttpStatus: check.httpStatus,
        causeDetail: check.errorDetail,
        failedCheckCount: state.consecutiveFailures,
      });
    } else {
      // Unconfirmed failure: keep the status, verify soon.
      nextCheckAt = Math.min(nextCheckAt, check.checkedAt + CONFIRMATION_RECHECK_MS);
    }
  } else {
    // Success (up or slow).
    if (isDown) effects.push({ type: 'resolveIncident', resolvedAt: check.checkedAt });
    state.consecutiveFailures = 0;
    state.firstFailureAt = null;
    state.lastFailureKind = null;
    if (check.outcome === 'slow') {
      state.consecutiveSlow = prev.consecutiveSlow + 1;
      const stillDegraded = prev.status === 'degraded';
      state.status =
        state.consecutiveSlow >= DEGRADED_SLOW_STREAK || stillDegraded ? 'degraded' : 'operational';
    } else {
      state.consecutiveSlow = 0;
      state.status = 'operational';
    }
  }

  return { state, nextCheckAt, statusChanged: state.status !== prev.status, effects };
}

export const initialSmState = (): SmState => ({
  status: 'pending',
  consecutiveFailures: 0,
  consecutiveSlow: 0,
  firstFailureAt: null,
  lastFailureKind: null,
  openIncidentId: null,
});

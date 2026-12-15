import type { CheckResult, TargetAlertState } from './types';

export interface AlertTransitionResult {
  shouldAlert: boolean;
  isRecovery: boolean;
  suppressedByCooldown: boolean;
  previousOutageStart: string | null;
  state: TargetAlertState;
}

export function createDefaultAlertState(): TargetAlertState {
  return {
    consecutiveDown: 0,
    alertFired: false,
    outageStart: null,
    cooldownRemaining: 0,
    lastTransition: null,
    lastStatus: null,
  };
}

/**
 * Pure, crash-safe alert state transition ported directly from status_monitor.py v4.1:
 * - DOWN during cooldown decrements cooldown without resetting it and suppresses duplicate alerts.
 * - DOWN outside cooldown fires an alert once consecutiveDown >= threshold.
 * - WARNING resets consecutiveDown but does NOT end an active outage (WARNING != recovery).
 * - UP after an alerted outage triggers recovery and enters cooldown; a plain UP clears stale cooldown.
 */
export function transitionAlertState(
  prevState: TargetAlertState | undefined,
  result: Pick<CheckResult, 'status' | 'timestamp'>,
  threshold: number,
  cooldownChecks = 3
): AlertTransitionResult {
  const safeThreshold = Math.max(1, Math.floor(threshold));
  const safeCooldown = Math.max(0, Math.floor(cooldownChecks));
  const next: TargetAlertState = prevState ? { ...prevState } : createDefaultAlertState();

  let shouldAlert = false;
  let isRecovery = false;
  let suppressedByCooldown = false;
  const previousOutageStart = next.outageStart;

  if (result.status === 'DOWN') {
    if (next.cooldownRemaining > 0) {
      next.cooldownRemaining -= 1;
      next.consecutiveDown += 1;
      suppressedByCooldown = true;
      if (!next.outageStart) {
        next.outageStart = result.timestamp;
      }
    } else {
      next.consecutiveDown += 1;
      if (!next.outageStart) {
        next.outageStart = result.timestamp;
      }
      if (next.consecutiveDown >= safeThreshold && !next.alertFired) {
        next.alertFired = true;
        shouldAlert = true;
      }
    }
  } else if (result.status === 'UP') {
    const wasInOutage = next.alertFired;
    if (wasInOutage && next.outageStart) {
      isRecovery = true;
      next.cooldownRemaining = safeCooldown;
    } else {
      // Plain UP clears any leftover cooldown from an earlier flap
      next.cooldownRemaining = 0;
    }
    next.consecutiveDown = 0;
    next.alertFired = false;
    next.outageStart = null;
  } else {
    // WARNING: site reachable but degraded — does not end an active outage
    next.consecutiveDown = 0;
  }

  if (next.lastStatus !== result.status) {
    next.lastTransition = result.timestamp;
  }
  next.lastStatus = result.status;

  return {
    shouldAlert,
    isRecovery,
    suppressedByCooldown,
    previousOutageStart,
    state: next,
  };
}

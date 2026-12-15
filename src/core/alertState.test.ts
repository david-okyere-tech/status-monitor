import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultAlertState, transitionAlertState } from './alertState';

test('fires alert once when consecutive DOWN reaches threshold and does not duplicate', () => {
  let state = createDefaultAlertState();

  const r1 = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:00:00Z' }, 3, 2);
  assert.equal(r1.shouldAlert, false);
  assert.equal(r1.state.consecutiveDown, 1);
  assert.equal(r1.state.outageStart, '2026-12-14T10:00:00Z');
  state = r1.state;

  const r2 = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:01:00Z' }, 3, 2);
  assert.equal(r2.shouldAlert, false);
  assert.equal(r2.state.consecutiveDown, 2);
  state = r2.state;

  const r3 = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:02:00Z' }, 3, 2);
  assert.equal(r3.shouldAlert, true);
  assert.equal(r3.state.alertFired, true);
  state = r3.state;

  const r4 = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:03:00Z' }, 3, 2);
  assert.equal(r4.shouldAlert, false);
  assert.equal(r4.state.alertFired, true);
  assert.equal(r4.state.consecutiveDown, 4);
});

test('WARNING does not clear an active outage or count as recovery', () => {
  let state = createDefaultAlertState();
  state = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:00:00Z' }, 1, 3).state;
  assert.equal(state.alertFired, true);

  const warn = transitionAlertState(state, { status: 'WARNING', timestamp: '2026-12-14T10:01:00Z' }, 1, 3);
  assert.equal(warn.isRecovery, false);
  assert.equal(warn.shouldAlert, false);
  assert.equal(warn.state.alertFired, true);
  assert.equal(warn.state.outageStart, '2026-12-14T10:00:00Z');
  assert.equal(warn.state.consecutiveDown, 0);
});

test('UP after alerted outage triggers recovery and enters cooldown; cooldown suppresses flap then expires', () => {
  let state = createDefaultAlertState();
  state = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:00:00Z' }, 1, 2).state;

  const rec = transitionAlertState(state, { status: 'UP', timestamp: '2026-12-14T10:05:00Z' }, 1, 2);
  assert.equal(rec.isRecovery, true);
  assert.equal(rec.previousOutageStart, '2026-12-14T10:00:00Z');
  assert.equal(rec.state.cooldownRemaining, 2);
  assert.equal(rec.state.alertFired, false);
  state = rec.state;

  // Cooldown check 1: suppressed
  const flap1 = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:06:00Z' }, 1, 2);
  assert.equal(flap1.shouldAlert, false);
  assert.equal(flap1.suppressedByCooldown, true);
  assert.equal(flap1.state.cooldownRemaining, 1);
  state = flap1.state;

  // Cooldown check 2: suppressed, reaches 0
  const flap2 = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:07:00Z' }, 1, 2);
  assert.equal(flap2.shouldAlert, false);
  assert.equal(flap2.suppressedByCooldown, true);
  assert.equal(flap2.state.cooldownRemaining, 0);
  state = flap2.state;

  // Next DOWN fires alert immediately
  const realOutage = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:08:00Z' }, 1, 2);
  assert.equal(realOutage.shouldAlert, true);
  assert.equal(realOutage.suppressedByCooldown, false);
});

test('plain UP clears stale cooldown so a future unrelated outage is not delayed', () => {
  let state = createDefaultAlertState();
  state = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:00:00Z' }, 1, 3).state;
  state = transitionAlertState(state, { status: 'UP', timestamp: '2026-12-14T10:01:00Z' }, 1, 3).state;
  assert.equal(state.cooldownRemaining, 3);

  // Another plain UP clears cooldown
  state = transitionAlertState(state, { status: 'UP', timestamp: '2026-12-14T10:02:00Z' }, 1, 3).state;
  assert.equal(state.cooldownRemaining, 0);

  // Unrelated outage alerts immediately
  const nextDown = transitionAlertState(state, { status: 'DOWN', timestamp: '2026-12-14T10:10:00Z' }, 1, 3);
  assert.equal(nextDown.shouldAlert, true);
});

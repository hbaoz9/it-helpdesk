import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  APPROACH_DURATION_MS,
  FADEOUT_DURATION_MS,
  GAMEOVER_BLINK_DURATION_MS,
  RESPAWN_BLINK_DURATION_MS,
  getEndSequencePhaseAt,
  getProgressFraction,
  isQueueLockedState,
  isQueueStackedState,
  shouldShowSessionActions,
  shouldShowTabletHoldControls,
  shouldShowTabletHudHideToggle,
} from './sessionState';

test('getProgressFraction maps tablet stages to expected bar ratios', () => {
  assert.equal(getProgressFraction(1), 0);
  assert.equal(getProgressFraction(2), 0.3331);
  assert.equal(getProgressFraction(3), 0.6661);
  assert.equal(getProgressFraction(4), 1);
  assert.equal(getProgressFraction(5), 1);
});

test('getEndSequencePhaseAt progresses through collision, game-over, fadeout, and respawn', () => {
  assert.equal(getEndSequencePhaseAt(-10), 'idle');
  assert.equal(getEndSequencePhaseAt(0), 'approaching');
  assert.equal(getEndSequencePhaseAt(APPROACH_DURATION_MS + 10), 'gameover-blink');
  assert.equal(
    getEndSequencePhaseAt(APPROACH_DURATION_MS + GAMEOVER_BLINK_DURATION_MS + 10),
    'fadeout',
  );
  assert.equal(
    getEndSequencePhaseAt(
      APPROACH_DURATION_MS + GAMEOVER_BLINK_DURATION_MS + FADEOUT_DURATION_MS + 10,
    ),
    'respawn',
  );
  assert.equal(
    getEndSequencePhaseAt(
      APPROACH_DURATION_MS +
        GAMEOVER_BLINK_DURATION_MS +
        FADEOUT_DURATION_MS +
        RESPAWN_BLINK_DURATION_MS,
    ),
    'idle',
  );
});

test('queue lock, session actions, and HUD toggle visibility follow stage rules', () => {
  assert.equal(isQueueLockedState(false, 'idle'), false);
  assert.equal(isQueueLockedState(true, 'idle'), true);
  assert.equal(isQueueLockedState(true, 'fadeout'), false);

  assert.equal(shouldShowSessionActions(true, 3, 'idle'), false);
  assert.equal(shouldShowSessionActions(true, 4, 'idle'), true);
  assert.equal(isQueueStackedState(true, 5, 'approaching'), true);

  assert.equal(shouldShowTabletHoldControls(1, 'idle'), false);
  assert.equal(shouldShowTabletHoldControls(2, 'idle'), false);
  assert.equal(shouldShowTabletHoldControls(3, 'idle'), true);
  assert.equal(shouldShowTabletHoldControls(4, 'idle'), false);
  assert.equal(shouldShowTabletHoldControls(5, 'idle'), true);
  assert.equal(shouldShowTabletHoldControls(3, 'approaching'), false);

  assert.equal(shouldShowTabletHudHideToggle(4, 'idle'), true);
  assert.equal(shouldShowTabletHudHideToggle(5, 'idle'), false);
  assert.equal(shouldShowTabletHudHideToggle(4, 'gameover-blink'), false);
});

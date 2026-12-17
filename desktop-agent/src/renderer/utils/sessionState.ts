export type TabletStage = 1 | 2 | 3 | 4 | 5;
export type EndSequencePhase =
  | 'idle'
  | 'approaching'
  | 'gameover-blink'
  | 'fadeout'
  | 'respawn';

export interface StageMetric {
  x: number;
  fillWidth: number;
}

export const STAGE_METRICS: Record<TabletStage, StageMetric> = {
  1: { x: 232, fillWidth: 0 },
  2: { x: 342, fillWidth: 85 },
  3: { x: 452, fillWidth: 170 },
  4: { x: 562, fillWidth: 255.2 },
  5: { x: 562, fillWidth: 255.2 },
};

export const PROGRESS_BAR_INNER_MAX_WIDTH = 255.2;

export const APPROACH_DURATION_MS = 550;
export const GAMEOVER_BLINK_DURATION_MS = 1400;
export const FADEOUT_DURATION_MS = 500;
export const RESPAWN_BLINK_DURATION_MS = 1000;

export function getProgressFraction(tabletStage: TabletStage): number {
  return Number((STAGE_METRICS[tabletStage].fillWidth / PROGRESS_BAR_INNER_MAX_WIDTH).toFixed(4));
}

export function getEndSequencePhaseAt(elapsedMs: number): EndSequencePhase {
  if (elapsedMs < 0) return 'idle';
  if (elapsedMs < APPROACH_DURATION_MS) return 'approaching';
  if (elapsedMs < APPROACH_DURATION_MS + GAMEOVER_BLINK_DURATION_MS) return 'gameover-blink';
  if (elapsedMs < APPROACH_DURATION_MS + GAMEOVER_BLINK_DURATION_MS + FADEOUT_DURATION_MS) {
    return 'fadeout';
  }
  if (
    elapsedMs <
    APPROACH_DURATION_MS +
      GAMEOVER_BLINK_DURATION_MS +
      FADEOUT_DURATION_MS +
      RESPAWN_BLINK_DURATION_MS
  ) {
    return 'respawn';
  }
  return 'idle';
}

export function isQueueLockedState(
  hasActiveTicket: boolean,
  endSequencePhase: EndSequencePhase = 'idle',
): boolean {
  return (
    hasActiveTicket &&
    (endSequencePhase === 'idle' ||
      endSequencePhase === 'approaching' ||
      endSequencePhase === 'gameover-blink')
  );
}

export function shouldShowSessionActions(
  hasActiveTicket: boolean,
  tabletStage: TabletStage,
  endSequencePhase: EndSequencePhase = 'idle',
): boolean {
  return (
    isQueueLockedState(hasActiveTicket, endSequencePhase) &&
    (tabletStage === 4 || tabletStage === 5)
  );
}

export function isQueueStackedState(
  hasActiveTicket: boolean,
  tabletStage: TabletStage,
  endSequencePhase: EndSequencePhase = 'idle',
): boolean {
  return shouldShowSessionActions(hasActiveTicket, tabletStage, endSequencePhase);
}

export function shouldShowTabletHoldControls(
  tabletStage: TabletStage,
  endSequencePhase: EndSequencePhase = 'idle',
): boolean {
  return endSequencePhase === 'idle' && (tabletStage === 3 || tabletStage === 5);
}

export function shouldShowTabletHudHideToggle(
  tabletStage: TabletStage,
  endSequencePhase: EndSequencePhase = 'idle',
): boolean {
  return tabletStage === 4 && endSequencePhase === 'idle';
}

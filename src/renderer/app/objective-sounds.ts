import { useEffect, useRef } from 'react';
import type { AppState, InGameBoardView, ObjectiveKindDto } from '../../shared/contract';
import { playSound, setSoundVolume } from '../lib/sounds';

/** How long before an objective appears its sound plays, in seconds. */
export const ALERT_S = 60;

type Objectives = InGameBoardView['objectives'];

/**
 * The objectives that went under a minute from one reading to the next. Without a reading before (the app
 * opened in the middle of a game) there is no way to tell, so none.
 */
export function objectivesDue(before: Objectives, now: Objectives): ObjectiveKindDto[] {
  return now
    .filter(({ kind, inS }) => {
      const last = before.find((objective) => objective.kind === kind)?.inS ?? null;
      return last !== null && inS !== null && last > ALERT_S && inS <= ALERT_S && inS > 0;
    })
    .map(({ kind }) => kind);
}

/** Says each objective's name a minute before it appears (D-157), whatever view is open. */
export function useObjectiveSounds(state: AppState | null): void {
  const before = useRef<Objectives>([]);
  const now = state?.phase === 'inGame' ? state.inGame?.board?.objectives : undefined;
  const on = state?.settings.sounds.objectives ?? false;
  const volume = state?.settings.sounds.volume ?? 50;
  useEffect(() => setSoundVolume(volume), [volume]);
  useEffect(() => {
    const due = objectivesDue(before.current, now ?? []);
    before.current = now ?? [];
    if (on) for (const kind of due) playSound(kind);
  }, [now, on]);
}

import type {
  ChampionId,
  ChampSelectAction,
  ChampSelectCell,
  ChampSelectSnapshot,
  ChampSelectState,
  EnemyCell,
} from './types';

/**
 * Reduces a champ select snapshot from the League client to the state the panel works from (M9).
 *
 * What the League client really sends, and this function relies on:
 * - an enemy's `championId` stays empty until the pick is locked; before that, a hover only shows as the
 *   `championId` of their pick action while it is in progress;
 * - bans only appear in `actions` (the top-level `bans` lists are usually empty), so both are read;
 * - an ally's hover is `hoverChampionId` (the client's pick intent) or their in-progress pick action.
 *
 * `previous` is the state of the same champ select, or null for its first snapshot. The revision grows
 * only when the reduced state changes: a snapshot that only moves the timer keeps the revision (and returns
 * `previous` itself), so data requested for it is not dropped as stale (section 5).
 */
export function reduceChampSelect(
  snapshot: ChampSelectSnapshot,
  previous: ChampSelectState | null,
): ChampSelectState {
  const picks = snapshot.actions.filter((action) => action.type === 'pick');
  const bans = bansOf(snapshot);
  const next: Omit<ChampSelectState, 'revision'> = {
    myCellId: snapshot.localCellId,
    myTeam: snapshot.myTeam.map((cell) => allyCell(cell, picksOf(picks, cell.cellId))),
    enemies: snapshot.theirTeam.map((cell) => enemyCell(cell, picksOf(picks, cell.cellId))),
    hasBans:
      bans.myTeam.length + bans.theirTeam.length > 0 ||
      snapshot.actions.some((action) => action.type === 'ban'),
    bans,
    timerPhase: snapshot.timer.phase,
  };
  if (previous !== null && sameState(previous, next)) return previous;
  return { revision: previous === null ? 1 : previous.revision + 1, ...next };
}

/** The champion an enemy cell stands for: the locked one, otherwise the hovered one. */
export function enemyChampion(cell: EnemyCell): ChampionId | null {
  return cell.locked ?? cell.hovered;
}

/** The champion an ally cell stands for: the locked (or selected) one, otherwise the hovered one. */
export function allyChampion(cell: ChampSelectCell): ChampionId | null {
  return cell.championId ?? cell.hoverChampionId;
}

/** My own cell, or null when the snapshot does not include it (spectating). */
export function myCell(state: ChampSelectState): ChampSelectCell | null {
  return state.myTeam.find((cell) => cell.cellId === state.myCellId) ?? null;
}

/**
 * Champions nobody can pick any more: banned, or locked by either team. Hovers do not count, since a
 * hovered champion can still be picked by whoever locks it first.
 */
export function unavailableChampions(state: ChampSelectState): Set<ChampionId> {
  const out = new Set<ChampionId>([...state.bans.myTeam, ...state.bans.theirTeam]);
  for (const cell of state.myTeam) if (cell.championId !== null) out.add(cell.championId);
  for (const cell of state.enemies) if (cell.locked !== null) out.add(cell.locked);
  return out;
}

function picksOf(picks: ChampSelectAction[], cellId: number): ChampSelectAction[] {
  return picks.filter((action) => action.actorCellId === cellId);
}

function lockedPick(picks: ChampSelectAction[]): ChampionId | null {
  return validChampion(
    picks.find((action) => action.completed && validChampion(action.championId))?.championId,
  );
}

function hoveredPick(picks: ChampSelectAction[]): ChampionId | null {
  return validChampion(
    picks.find((action) => action.inProgress && !action.completed && validChampion(action.championId))
      ?.championId,
  );
}

function allyCell(cell: ChampSelectCell, picks: ChampSelectAction[]): ChampSelectCell {
  const championId = validChampion(cell.championId) ?? lockedPick(picks);
  const hover = validChampion(cell.hoverChampionId) ?? hoveredPick(picks);
  return { ...cell, championId, hoverChampionId: championId === null ? hover : null };
}

function enemyCell(cell: ChampSelectCell, picks: ChampSelectAction[]): EnemyCell {
  const locked = lockedPick(picks) ?? validChampion(cell.championId);
  const hovered = locked === null ? (hoveredPick(picks) ?? validChampion(cell.hoverChampionId)) : null;
  return { cellId: cell.cellId, locked, hovered };
}

/** The bans of each team; both can ban the same champion. */
function bansOf(snapshot: ChampSelectSnapshot): ChampSelectState['bans'] {
  const done = snapshot.actions.filter((action) => action.type === 'ban' && action.completed);
  const of = (cells: ChampSelectCell[], listed: ChampionId[]): ChampionId[] => {
    const ids = done
      .filter((action) => cells.some((cell) => cell.cellId === action.actorCellId))
      .map((action) => action.championId);
    return [...new Set([...ids, ...listed].map(validChampion).filter((id) => id !== null))];
  };
  return {
    myTeam: of(snapshot.myTeam, snapshot.bans.myTeam),
    theirTeam: of(snapshot.theirTeam, snapshot.bans.theirTeam),
  };
}

/** The client uses 0 for "none" and -1 for "no ban"; both mean no champion. */
function validChampion(id: ChampionId | null | undefined): ChampionId | null {
  return typeof id === 'number' && id > 0 ? id : null;
}

function sameState(a: ChampSelectState, b: Omit<ChampSelectState, 'revision'>): boolean {
  return (
    a.myCellId === b.myCellId &&
    a.timerPhase === b.timerPhase &&
    a.hasBans === b.hasBans &&
    JSON.stringify(a.myTeam) === JSON.stringify(b.myTeam) &&
    JSON.stringify(a.enemies) === JSON.stringify(b.enemies) &&
    JSON.stringify(a.bans) === JSON.stringify(b.bans)
  );
}

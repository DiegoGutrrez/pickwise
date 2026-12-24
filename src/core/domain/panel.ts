import { allyChampion, enemyChampion, unavailableChampions } from './champ-select';
import { duoCell, duoRole, roleOfMine } from './duo';
import { rank } from './rank';
import type { RoleAssignment, RoleOverrides } from './roles';
import type {
  BlindSort,
  ChampionId,
  ChampionListEntry,
  ChampSelectState,
  CounterSort,
  MergedStat,
  PanelData,
  RankedEntry,
  Settings,
} from './types';

export interface PanelInput {
  state: ChampSelectState;
  /** The role of each enemy cell, from `guessEnemyRoles` (overrides already applied). */
  roles: RoleAssignment;
  /** The manual choices, to tell a guessed enemy laner from a chosen one. */
  overrides: RoleOverrides;
  /** The merged matchups of the enemy in my role (`mergeMatchups`); null while unknown or not loaded. */
  counters: MergedStat[] | null;
  /** The merged synergies of my duo (`mergeSynergies`); null while unknown or not loaded. */
  duos: MergedStat[] | null;
  /** The merged tier list of my role (`mergeTierList`), for the blind list; null when not loaded. */
  tierList: MergedStat[] | null;
  settings: Settings;
  lists: readonly ChampionListEntry[];
  /** The sort chosen in this champ select; by default the one in the settings (D-019). */
  counterSort?: CounterSort;
  /** By default *Win rate* (ui-window.md, blind). */
  blindSort?: BlindSort;
  /** Passed through: the data service knows the age of what it served. */
  dataAge: PanelData['dataAge'];
  /** See `RankOptions.personal`. */
  personal?: ReadonlyMap<ChampionId, number>;
}

/**
 * What the champ select panel needs (M9), before any layout decision:
 * - the enemy in my role, locked or hovered, and whether that role is a guess;
 * - my duo: the ally in the role `duoRole` gives (D-117), locked or hovered;
 * - counters, duos and the blind list ranked with the user's settings and lists, leaving out the
 *   champions already banned or locked. A list is null while what it depends on is unknown;
 * - best picks: the champions in both counters and duos, both above 50%, score = (counter WR − 50) + (duo WR − 50),
 *   ordered by that score alone (D-086, D-087).
 * Lists are not cut to *rows per list*: the presenter does that, after the overlap is computed on all rows.
 */
export function buildPanel(input: PanelInput): PanelData {
  const { state, settings, lists } = input;
  const exclude = unavailableChampions(state);
  const enemyLaner = findEnemyLaner(input);
  const myDuo = findDuo(input);

  const counters =
    input.counters === null || enemyLaner === null
      ? null
      : rank(
          input.counters,
          settings,
          lists,
          { list: 'counters', sort: input.counterSort ?? settings.display.counterSort },
          { exclude },
        );
  const duos =
    input.duos === null || myDuo === null
      ? null
      : rank(input.duos, settings, lists, { list: 'duos' }, { exclude });
  const blind =
    input.tierList === null
      ? null
      : rank(
          input.tierList,
          settings,
          lists,
          { list: 'blind', sort: input.blindSort ?? 'winRate' },
          { exclude, ...(input.personal === undefined ? {} : { personal: input.personal }) },
        );

  return {
    enemyLaner,
    myDuo,
    counters,
    duos,
    overlap: counters === null || duos === null ? null : overlapOf(counters, duos),
    blind,
    dataAge: input.dataAge,
  };
}

function findEnemyLaner(input: PanelInput): PanelData['enemyLaner'] {
  const role = roleOfMine(input.state);
  const cell = input.state.enemies.find((enemy) => input.roles[enemy.cellId] === role);
  const championId = cell === undefined ? null : enemyChampion(cell);
  if (cell === undefined || championId === null) return null;
  return { championId, guessed: input.overrides[cell.cellId] !== role };
}

function findDuo({ state, settings }: PanelInput): ChampionId | null {
  const cell = duoCell(state, duoRole(roleOfMine(state), settings.duos));
  return cell === undefined ? null : allyChampion(cell);
}

function overlapOf(counters: RankedEntry[], duos: RankedEntry[]): NonNullable<PanelData['overlap']> {
  const duoOf = new Map(duos.map((entry) => [entry.stat.championId, entry]));
  return counters
    .flatMap((counter) => {
      const duo = duoOf.get(counter.stat.championId);
      if (duo === undefined || counter.stat.wr <= 50 || duo.stat.wr <= 50) return [];
      const score = counter.stat.wr - 50 + (duo.stat.wr - 50);
      return [{ championId: counter.stat.championId, counter, duo, score }];
    })
    .sort((a, b) => b.score - a.score || a.championId - b.championId);
}

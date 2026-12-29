import { allyChampion, enemyChampion } from '../../domain/champ-select';
import { recommendedVariant } from '../../domain/builds';
import { DUO_OPTIONS } from '../../domain/duo';
import type {
  Badge,
  BuildVariant,
  ChampionId,
  ChampionInfo,
  ChampionListEntry,
  ChampSelectState,
  ItemId,
  ItemInfo,
  MatchupNote,
  RankedEntry,
  Role,
  Settings,
} from '../../domain/types';
import {
  LANE_ORDER,
  type BadgeKind,
  type ChampSelectView,
  type ListRowView,
  type MatchupFocusView,
  type PersonalListsView,
  type RecordView,
  type TeamSlotView,
  type VariantSummaryView,
} from '../../../shared/contract';
import { mostPlayedSpells, type BuildSession } from '../champ-select/build-session';
import type { ChampSelectSession } from '../champ-select/champ-select-session';
import { presentChampionSheet } from './champion-sheet-view';

/** What the presenter reads; it only turns it into what the views draw. */
export interface PresenterInput {
  session: ChampSelectSession;
  builds: BuildSession;
  settings: Settings;
  lists: readonly ChampionListEntry[];
  notes: readonly MatchupNote[];
  /** My stored results with a champion against another; null when not read yet or never played. */
  record: (myChampionId: ChampionId, vsChampionId: ChampionId) => RecordView | null;
  /** Data Dragon items, for costs and the build focus; empty until loaded. */
  items: ReadonlyMap<ItemId, ItemInfo>;
  /** Data Dragon champions; empty until loaded. */
  champions: ReadonlyMap<ChampionId, ChampionInfo>;
  now: Date;
}

export function presentChampSelect(input: PresenterInput): ChampSelectView | null {
  const { session, settings, lists } = input;
  const state = session.current;
  const panel = session.panel(settings, lists);
  if (!state || !panel) return null;

  // Only best synergies is cut; the other lists are shown whole and scroll (D-126).
  const rows = settings.display.rowsPerList;
  const { counters: counterSort, blind: blindSort } = session.sorts;
  return {
    enemyTeam: enemySlots(session, state),
    myTeam: allySlots(session, state),
    bans: teamBans(input, state),
    myRole: session.myRole(),
    duoRole: session.duoRole(),
    duoOptions: [...DUO_OPTIONS[session.myRole()]],
    enemyLanerId: panel.enemyLaner?.championId ?? null,
    myDuoId: panel.myDuo,
    counterSort: counterSort ?? settings.display.counterSort,
    ...(blindSort && { blindSort }),
    counters: (panel.counters ?? []).map(listRow),
    blind: (panel.blind ?? []).map(listRow),
    duos: (panel.duos ?? []).map(listRow),
    best: (panel.overlap ?? []).slice(0, rows).map(({ championId, counter, duo, score }) => ({
      championId,
      counterWinRate: counter.stat.wr,
      duoWinRate: duo.stat.wr,
      score,
      badges: badges([...new Set([...counter.badges, ...duo.badges])]),
    })),
    loading: session.loading(),
    focus: matchupFocus(input),
    sheet: presentChampionSheet(input),
    lists: personalLists(lists),
    locked: session.locked !== null,
  };
}

export function personalLists(lists: readonly ChampionListEntry[]): PersonalListsView {
  const of = (list: ChampionListEntry['list']): ChampionId[] =>
    lists.filter((entry) => entry.list === list).map((entry) => entry.championId);
  return { favorite: of('favorite'), penalized: of('penalized'), hidden: of('hidden') };
}

/** The note of this exact matchup, or else the one for any of my champions. */
export function noteFor(
  notes: readonly MatchupNote[],
  myChampionId: ChampionId,
  vsChampionId: ChampionId | null,
): string {
  const against = notes.filter((note) => note.vsChampionId === vsChampionId);
  const note =
    against.find((entry) => entry.myChampionId === myChampionId) ??
    against.find((entry) => entry.myChampionId === null);
  return note?.text ?? '';
}

export function variantSummary(variant: BuildVariant, recommended: BuildVariant | null): VariantSummaryView {
  return {
    key: variant.key,
    name: variant.name,
    keystoneId: variant.runes.runeIds[0] ?? 0,
    spells: mostPlayedSpells(variant),
    winRate: winRate(variant) ?? 0,
    games: variant.games,
    pickRate: variant.pickRate ?? null,
    recommended: variant.key === recommended?.key,
  };
}

/** In percent; null without games. */
export function winRate({ wins, games }: { wins: number; games: number }): number | null {
  return games > 0 ? (100 * wins) / games : null;
}

function matchupFocus({ session, builds, notes, record }: PresenterInput): MatchupFocusView | null {
  const championId = session.focused;
  if (championId === null) return null;
  const vsChampionId = session.enemyLaner();
  const variants = session.variantsOf(championId);
  const shown = variants && builds.shownVariant(championId, variants);
  const recommended = variants && recommendedVariant(variants);
  return {
    championId,
    vsChampionId,
    record: vsChampionId === null ? null : record(championId, vsChampionId),
    note: noteFor(notes, championId, vsChampionId),
    variants: variants && variants.map((variant) => variantSummary(variant, recommended)),
    selectedVariantKey: shown?.key ?? null,
    importStatus: shown
      ? builds.status(championId, shown.key, builds.editOf(championId, shown.key) ?? shown.runes)
      : { state: 'idle', what: null, pageName: null },
  };
}

// ─── Teams ───────────────────────────────────────────────────────────────────────────────────────────

/** Five slots in lane order; a slot whose player has shown no champion is empty (D-050). */
export function enemySlots(session: ChampSelectSession, state: ChampSelectState): TeamSlotView[] {
  const roles = session.roles();
  return LANE_ORDER.map((role) => {
    const cell = state.enemies.find((enemy) => roles[enemy.cellId] === role);
    const championId = cell ? enemyChampion(cell) : null;
    return {
      role,
      cellId: championId === null ? null : (cell?.cellId ?? null),
      championId,
      hovering: championId !== null && cell?.locked === null,
      isMe: false,
      isPartner: false,
      roleSource: cell && session.manualRoles[cell.cellId] !== undefined ? 'manual' : 'guessed',
    };
  });
}

/** My team by the role the client gives; without one (blind pick) players fill the lanes left, in order. */
export function allySlots(session: ChampSelectSession, state: ChampSelectState): TeamSlotView[] {
  const duo = session.duo();
  const byRole = new Map<Role, (typeof state.myTeam)[number]>();
  const rest: typeof state.myTeam = [];
  for (const cell of state.myTeam) {
    if (cell.assignedRole && !byRole.has(cell.assignedRole)) byRole.set(cell.assignedRole, cell);
    else rest.push(cell);
  }
  return LANE_ORDER.map((role) => {
    const cell = byRole.get(role) ?? rest.shift();
    const championId = cell ? allyChampion(cell) : null;
    return {
      role,
      cellId: cell?.cellId ?? null,
      championId,
      hovering: championId !== null && cell?.championId === null,
      isMe: cell?.cellId === state.myCellId,
      isPartner: cell !== undefined && cell.cellId === duo?.cellId,
      roleSource: 'client',
    };
  });
}

/** Each team's bans; the ones played in my position are marked, since my lists miss them (D-140). */
function teamBans({ session, settings }: PresenterInput, state: ChampSelectState): ChampSelectView['bans'] {
  if (!state.hasBans) return null;
  const mine = session.roleChampions(settings.thresholds.minSharePct);
  const of = (ids: ChampionId[]) => ids.map((championId) => ({ championId, inMyRole: mine.has(championId) }));
  return { enemy: of(state.bans.theirTeam), ally: of(state.bans.myTeam) };
}

// ─── Rows ────────────────────────────────────────────────────────────────────────────────────────────

function listRow({ stat, badges: kinds }: RankedEntry): ListRowView {
  return {
    championId: stat.championId,
    winRate: stat.wr,
    baseWinRate: stat.baseWr,
    games: stat.games,
    perSource: stat.perSource.map(({ source, games }) => ({ source, games })),
    badges: badges(kinds),
  };
}

const badges = (kinds: readonly Badge[]): BadgeKind[] =>
  kinds.map((kind) => (kind === 'counter' ? 'realCounter' : kind));

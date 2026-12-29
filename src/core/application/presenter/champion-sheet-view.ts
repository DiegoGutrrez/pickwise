import { sheetExtremes, standingOf, type SheetRow } from '../../domain/champion-sheet';
import { buildItems } from '../../domain/focus';
import { badgesOf, listsByChampion, reliabilityOf } from '../../domain/rank';
import type { ChampionSheetView, SheetPairView } from '../../../shared/contract';
import { mostPlayedSpells } from '../champ-select/build-session';
import type { SheetPair } from '../champ-select/champ-select-session';
import type { PresenterInput } from './champ-select-view';

/** The champion sheet (D-163); null until a champion is clicked. */
export function presentChampionSheet({
  session,
  builds,
  settings,
  lists,
}: PresenterInput): ChampionSheetView | null {
  const data = session.sheet();
  const state = session.current;
  if (!data || !state) return null;

  const { championId } = data;
  const { minSharePct } = settings.thresholds;
  const variants = session.variantsOf(championId);
  const variant = variants && builds.shownVariant(championId, variants);
  const runes = variant && (builds.editOf(championId, variant.key) ?? variant.runes);

  const tierList = session.roleStats();
  const own = tierList.find((stat) => stat.championId === championId);
  const lane = data.enemies.find((enemy) => enemy.role === session.myRole())?.stat ?? null;
  const badgeStat = lane ?? own;
  const badges = badgeStat
    ? badgesOf(badgeStat, listsByChampion(lists).get(championId), settings.thresholds, lane !== null)
    : [];

  const exclude = new Set([...state.bans.myTeam, ...state.bans.theirTeam]);
  const matchups =
    data.matchups &&
    sheetExtremes(data.matchups, 'against', { minSharePct, exclude, pinned: pinnedOf(data.enemies) });
  const synergies =
    data.synergies &&
    sheetExtremes(data.synergies, 'with', { minSharePct, exclude, pinned: pinnedOf(data.allies) });

  return {
    championId,
    badges: badges.map((kind) => (kind === 'counter' ? 'realCounter' : kind)),
    standing: standingOf(tierList, championId, minSharePct),
    // The stat shards are not shown.
    runeIds: runes ? runes.runeIds.slice(0, 6) : [],
    spells: variant ? mostPlayedSpells(variant) : null,
    core: variant ? buildItems(variant) : [],
    enemies: data.enemies.map(pairView),
    allies: data.allies.map(pairView),
    matchups: matchups && { goodInto: matchups.best, strugglesInto: matchups.worst },
    synergies: synergies && { bestWith: synergies.best, worstWith: synergies.worst },
  };
}

const pinnedOf = (pairs: readonly SheetPair[]): SheetRow[] =>
  pairs.flatMap(({ championId, stat }) =>
    championId === null || !stat ? [] : [{ championId, winRate: stat.wr }],
  );

function pairView({ role, championId, stat, loading }: SheetPair): SheetPairView {
  return {
    role,
    championId,
    winRate: stat?.wr ?? null,
    advantage: stat?.delta ?? null,
    games: stat?.games ?? 0,
    lowSample: stat !== null && reliabilityOf(stat.games) === 'low',
    loading,
  };
}

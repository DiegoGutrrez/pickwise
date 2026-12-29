import { MIN_BUILD_SHARE, recommendedVariant } from '../../domain/builds';
import { buildFocus, buildItems } from '../../domain/focus';
import { itemGroups, type ItemGroup } from '../../domain/item-groups';
import { COMPANION_AIMS, jungleCompanions } from '../../domain/jungle-item';
import { startingSet, supportUpgrades, UPGRADE_AIMS, type SupportUpgrade } from '../../domain/support-item';
import { reliabilityOf } from '../../domain/rank';
import { usualDamage } from '../../domain/threat';
import type { BuildVariant, Filters, ItemId, ItemInfo } from '../../domain/types';
import {
  LANE_ORDER,
  type BuildVariantView,
  type BuildView,
  type DataScope,
  type ItemGroupView,
  type JungleCompanionView,
  type LaneMatchupView,
  type SupportUpgradeView,
} from '../../../shared/contract';
import {
  allySlots,
  enemySlots,
  noteFor,
  variantSummary,
  winRate,
  type PresenterInput,
} from './champ-select-view';

/**
 * The build view of the champion I locked (D-052); null before. No source gives the enemy threats or what a
 * variant is for, so those stay empty: the view hides them.
 */
export function presentBuild(input: PresenterInput): BuildView | null {
  const { session, builds, now } = input;
  const state = session.current;
  const championId = session.locked;
  if (!state || championId === null) return null;

  const variants = session.variantsOf(championId);
  const shown = variants && builds.shownVariant(championId, variants);
  const vsChampionId = session.enemyLaner();
  const enemyTeam = enemySlots(session, state).map((slot) => slot.championId);
  const myTeam = allySlots(session, state).map((slot) => slot.championId);
  const damageOf = (team: readonly (number | null)[]) =>
    usualDamage(team.flatMap((id) => (id === null ? [] : (input.champions.get(id)?.key ?? []))));
  return {
    championId,
    role: session.myRole(),
    finalizationMs: session.finalizationMs(now.getTime()),
    vsChampionId,
    partnerChampionId: session.duo()?.championId ?? null,
    enemyTeam,
    myTeam,
    laneMatchups: LANE_ORDER.map((role) => laneMatchup(session.laneMatchup(role))),
    record: vsChampionId === null ? null : input.record(championId, vsChampionId),
    note: noteFor(input.notes, championId, vsChampionId),
    damage: damageOf(enemyTeam),
    myDamage: damageOf(myTeam),
    threats: [],
    variants: (variants ?? []).map((variant) => variantView(input, variant, variants ?? [])),
    scope: scopeOf(session.buildFilters(championId)),
    selectedVariantKey: shown?.key ?? null,
    loading: variants === null,
    importStatus: {
      ...(shown
        ? builds.status(championId, shown.key, builds.editOf(championId, shown.key) ?? shown.runes)
        : { state: 'idle' as const, what: null, pageName: null }),
      variantKey: builds.importedVariant(championId),
    },
  };
}

function laneMatchup({
  stat,
  loading,
}: ReturnType<PresenterInput['session']['laneMatchup']>): LaneMatchupView {
  return {
    winRate: stat?.wr ?? null,
    games: stat?.games ?? 0,
    lowSample: stat !== null && reliabilityOf(stat.games) === 'low',
    loading,
  };
}

function variantView(
  { session, builds, items }: PresenterInput,
  variant: BuildVariant,
  all: readonly BuildVariant[],
): BuildVariantView {
  const recommended = recommendedVariant(all);
  const total = all.reduce((sum, { games }) => sum + games, 0);
  const spells = [...variant.spells].sort((a, b) => b.games - a.games);
  const starting = startingSet(variant);
  const cost = (itemId: ItemId) => items.get(itemId)?.gold.total ?? 0;
  const skills = [...variant.skillOrders].sort((a, b) => b.games - a.games)[0];
  return {
    ...variantSummary(variant, recommended),
    reasons:
      variant.key !== recommended?.key
        ? []
        : [{ kind: variant.games >= MIN_BUILD_SHARE * total ? 'winRate' : 'mostPlayed' }],
    purpose: null,
    focus: buildFocus(variant, items),
    recommendedRunes: variant.runes,
    runes: builds.editOf(variant.championId, variant.key) ?? variant.runes,
    runeOptions: variant.runeOptions.map((option) => ({
      runeId: option.runeId,
      ...(option.slot !== undefined && { slot: option.slot }),
      pickRate: option.pickRate,
      winRate: winRate(option),
    })),
    spellPairs: spells.map((pair) => ({
      spells: pair.spells,
      winRate: winRate(pair) ?? 0,
      pickRate: pair.pickRate,
    })),
    selectedSpellPair: 0,
    startingItems: countItems(starting?.items ?? []),
    core: [...buildItems(variant).map((itemId) => ({ itemId, cost: cost(itemId) }))],
    supportUpgrades: supportUpgrades(variant, session.itemStats, items).map((upgrade) =>
      upgradeView(upgrade),
    ),
    companions: companionViews(variant),
    situational: groupsView(itemGroups(variant, session.itemStats, items), items),
    skills: skills
      ? { maxOrder: skills.maxOrder, sequence: skills.sequence, winRate: winRate(skills) }
      : null,
  };
}

export const upgradeView = (
  { itemId, share }: SupportUpgrade,
  state: SupportUpgradeView['state'] = 'later',
): SupportUpgradeView => ({ itemId, aim: UPGRADE_AIMS.get(itemId) ?? 'survive', share, state });

export const scopeOf = (filters: Filters | null): DataScope | null =>
  filters && { tier: filters.tier, region: filters.region };

export const companionViews = (build: BuildVariant): JungleCompanionView[] =>
  jungleCompanions(build).map(({ itemId, share }) => ({
    itemId,
    aim: COMPANION_AIMS.get(itemId) ?? 'stick',
    share,
  }));

/** The groups with prices, and what I carry of them. */
export function groupsView(
  groups: readonly ItemGroup[],
  items: ReadonlyMap<ItemId, ItemInfo>,
  owned: (itemId: ItemId) => boolean = () => false,
): ItemGroupView[] {
  return groups.map(({ use, items: list }) => ({
    use,
    items: list.map((item) => ({
      ...item,
      cost: items.get(item.itemId)?.gold.total ?? 0,
      owned: owned(item.itemId),
    })),
  }));
}

/** Two potions come as the same item twice. */
function countItems(items: readonly ItemId[]): { itemId: ItemId; count: number }[] {
  const counts = new Map<ItemId, number>();
  for (const itemId of items) counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
  return [...counts].map(([itemId, count]) => ({ itemId, count }));
}

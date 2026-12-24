/*
 * The in-game view model (in-game-design.md) from the session: the build against what I carry, what this
 * game asks for, and the board.
 */
import {
  gameNeeds,
  HAS_WOUNDS,
  itemUse,
  situationalOptions,
  type Need,
  type SituationalOption,
} from '../../domain/advice';
import { recommendedCore, recommendedVariant } from '../../domain/builds';
import { buildFocus, buildItems } from '../../domain/focus';
import {
  finishedBoots,
  goldToFinish,
  hasItem,
  itemsGold,
  laneGold,
  myPlayer,
  nextObjectives,
  withMyBoots,
} from '../../domain/in-game';
import { itemGroups } from '../../domain/item-groups';
import type { LiveGame, LivePlayer } from '../../domain/live';
import { SUPPORT_ITEM_IDS } from '../../domain/personal';
import { QUEST_DONE, startingSet, SUPPORT_UPGRADES, supportUpgrades } from '../../domain/support-item';
import type { BuildVariant, ItemId, ItemInfo } from '../../domain/types';
import type {
  EvidenceView,
  InGameAdviceView,
  InGameBoardView,
  InGameBuildView,
  InGamePlanView,
  InGameSkillsView,
  InGameView,
} from '../../../shared/contract';
import type { InGameSession } from '../in-game/in-game-session';
import { groupsView, upgradeView } from './build-view';
import { winRate } from './champ-select-view';

const CONTROL_WARD: ItemId = 2055;
/** An item my champion's players buy at least this often counts as one they buy. */
const BOUGHT_SHARE = 0.01;
/** A finished item from this price counts as a legendary. */
const LEGENDARY_GOLD = 1600;
/** The game time until which missing the starting items still means "buy them". */
const START_UNTIL_S = 90;

type Items = ReadonlyMap<ItemId, ItemInfo>;

interface Context {
  session: InGameSession;
  items: Items;
  game: LiveGame | null;
  me: LivePlayer | null;
  owned: ReadonlySet<ItemId>;
  needs: Need[];
}

export function presentInGame(session: InGameSession, items: Items): InGameView {
  const game = session.game;
  const me = game && myPlayer(game);
  const partner =
    game && me
      ? (game.players.find((p) => p.team === me.team && !p.isMe && p.role === partnerRole(me)) ?? null)
      : null;
  const context: Context = {
    session,
    items,
    game,
    me,
    owned: new Set(me?.items.map((item) => item.itemId)),
    needs:
      game && me
        ? gameNeeds(
            game.players.filter((p) => p.team !== me.team),
            partner,
          )
        : [],
  };
  const builds = session.builds ?? [];
  const selected = session.selected;
  const options = selected ? situationalFor(context, selected) : [];
  const recommended = recommendedVariant(builds);
  return {
    gameTimeS: game?.gameTimeS ?? null,
    paused: session.paused,
    championId: session.championId,
    loading: session.loading,
    builds: builds.map((build) =>
      buildView(build, recommended, items, game && me ? situationalFor(context, build) : []),
    ),
    selectedBuildKey: selected?.key ?? null,
    plan: selected ? planView(context, selected, options) : null,
    skills: selected ? skillsView(context, selected) : null,
    advice: game && me ? adviceView(context, builds, selected, options) : null,
    itemGroups: selected ? groupsOf(context, selected) : [],
    board: game ? boardView(context, game) : loadingBoard(),
  };
}

const partnerRole = (me: LivePlayer) => (me.role === 'BOTTOM' ? 'UTILITY' : 'BOTTOM');

/** On the loading screen only the first spawns are known. */
const loadingBoard = (): InGameBoardView => ({
  lanes: [],
  history: [],
  marks: [],
  objectives: nextObjectives([], 0).map(({ kind, inS }) => ({
    kind,
    inS,
    atS: inS,
    taken: null,
    souls: null,
  })),
});

const has = (build: BuildVariant, options: readonly SituationalOption[]) => {
  const own = new Set(buildItems(build));
  return options.map((o) => o.itemId).filter((id) => own.has(id));
};

function buildView(
  build: BuildVariant,
  recommended: BuildVariant | null,
  items: Items,
  options: readonly SituationalOption[],
): InGameBuildView {
  const core = recommendedCore(build.core, build.games)?.items ?? [];
  const lengths = build.byGameLength;
  const length = (l: { games: number; wins: number }) => ({ winRate: winRate(l) ?? 0, games: l.games });
  return {
    key: build.key,
    name: build.name,
    keystoneId: build.runes.runeIds[0] ?? 0,
    signatureItemId: core.find((id) => !items.get(id)?.tags.includes('Boots')) ?? core[0] ?? null,
    winRate: winRate(build) ?? 0,
    games: build.games,
    pickRate: build.pickRate ?? null,
    recommended: build.key === recommended?.key,
    fits: has(build, options).length > 0,
    focus: buildFocus(build, items),
    byGameLength: lengths && {
      short: length(lengths.under25),
      mid: length(lengths.from25to35),
      long: length(lengths.over35),
    },
  };
}

/** What I need to finish: the build's items, with my own boots. */
const myItems = ({ owned, items }: Context, build: BuildVariant) =>
  withMyBoots(buildItems(build), owned, items);

const myUpgrade = ({ owned }: Context) => SUPPORT_UPGRADES.find((id) => owned.has(id)) ?? null;

/** The upgrades to choose from; the one I took is always there, even when few players take it. */
function upgradesOf(context: Context, build: BuildVariant) {
  const { session, items, owned } = context;
  const options = supportUpgrades(build, session.itemStats, items);
  const mine = myUpgrade(context);
  if (options.length > 0 && mine !== null && !options.some((o) => o.itemId === mine)) {
    options.push({ itemId: mine, share: null });
  }
  return options.map((option, index) =>
    upgradeView(
      option,
      option.itemId === mine
        ? 'bought'
        : index === 0 && mine === null && owned.has(QUEST_DONE)
          ? 'next'
          : 'later',
    ),
  );
}

function groupsOf({ session, items, owned }: Context, build: BuildVariant) {
  const groups = itemGroups(build, session.itemStats, items, { boots: finishedBoots(owned, items) === null });
  return groupsView(groups, items, (id) => hasItem(id, owned, items));
}

function situationalFor({ session, items, needs }: Context, build: BuildVariant): SituationalOption[] {
  const stats = session.itemStats;
  const inSlots = new Set(build.slots.flatMap((slot) => slot.options.map((o) => o.itemId)));
  const buys = (itemId: ItemId) =>
    inSlots.has(itemId) || stats.some((s) => s.itemId === itemId && (s.pickRate ?? 0) >= BOUGHT_SHARE);
  return situationalOptions(needs, buildFocus(build, items), buys);
}

/** A full item outside the build: a finished legendary, or other boots than its own. */
function offPath({ items, me }: Context, path: readonly ItemId[]): ItemId[] {
  const boots = (id: ItemId) => items.get(id)?.tags.includes('Boots') ?? false;
  return (me?.items ?? [])
    .map((item) => item.itemId)
    .filter((id) => {
      const info = items.get(id);
      if (!info || path.includes(id) || SUPPORT_ITEM_IDS.includes(id)) return false;
      if (boots(id)) return info.from.length > 0 && path.some(boots);
      return info.into.length === 0 && info.gold.total >= LEGENDARY_GOLD;
    });
}

function planView(context: Context, build: BuildVariant, options: SituationalOption[]): InGamePlanView {
  const { items, owned, me } = context;
  const starting = startingSet(build);
  const core = recommendedCore(build.core, build.games);
  const bought = (id: ItemId) => hasItem(id, owned, items);
  const own = myItems(context, build);
  const coreIds = own.slice(0, core?.items.length ?? 0);
  const myBoots = finishedBoots(owned, items);
  const secondPair = (id: ItemId) => myBoots !== null && (items.get(id)?.tags.includes('Boots') ?? false);
  const next = own.find((id) => !bought(id));
  const asked = (id: ItemId) => options.some((o) => o.itemId === id);
  const slots = [...build.slots]
    .sort((a, b) => a.slot - b.slot)
    .map((slot, index) => {
      const mine = own[coreIds.length + index];
      const others = slot.options
        .filter((o) => !own.includes(o.itemId) && !secondPair(o.itemId))
        .sort((a, b) => Number(asked(b.itemId)) - Number(asked(a.itemId)) || b.games - a.games)
        .slice(0, 2);
      const ownOption = slot.options.find((o) => o.itemId === mine);
      const view = (itemId: ItemId, option: (typeof slot.options)[number] | undefined) => ({
        itemId,
        winRate: option ? winRate(option) : null,
        pickRate: option?.pickRate ?? null,
        own: itemId === mine,
        use: options.find((o) => o.itemId === itemId)?.need ?? itemUse(itemId),
        asked: asked(itemId),
        bought: bought(itemId),
        next: itemId === next,
      });
      return {
        slot: slot.slot,
        options: [
          ...(mine === undefined ? [] : [view(mine, ownOption)]),
          ...others.map((o) => view(o.itemId, o)),
        ],
      };
    });
  const path = [...(starting?.items.filter((id) => SUPPORT_ITEM_IDS.includes(id)) ?? []), ...own];
  const startItems = new Map<ItemId, number>();
  for (const id of starting?.items ?? []) startItems.set(id, (startItems.get(id) ?? 0) + 1);
  return {
    start: {
      items: [...startItems].map(([itemId, count]) => ({ itemId, count })),
      winRate: starting ? winRate(starting) : null,
      bought: SUPPORT_ITEM_IDS.some((id) => owned.has(id)),
    },
    upgrades: upgradesOf(context, build),
    core: {
      items: coreIds.map((itemId) => ({
        itemId,
        state: bought(itemId)
          ? ('bought' as const)
          : itemId === next
            ? ('next' as const)
            : ('later' as const),
      })),
      winRate: core ? winRate(core) : null,
    },
    slots,
    bought: path.filter(bought).length,
    total: path.length,
    goldToFinish: Math.round(goldToFinish(own, me?.items ?? [], items)),
    offPath: offPath(context, path),
  };
}

function skillsView({ session, game }: Context, build: BuildVariant): InGameSkillsView | null {
  const orders = [...build.skillOrders].sort((a, b) => b.games - a.games).slice(0, 3);
  const selected = Math.min(session.skillChoice, orders.length - 1);
  const order = orders[selected];
  if (!order) return null;
  const levels = game?.abilityLevels;
  return {
    orders: orders.map((o) => ({ maxOrder: o.maxOrder, winRate: winRate(o), games: o.games })),
    selected,
    sequence: order.sequence,
    done: levels ? levels.Q + levels.W + levels.E + levels.R : 0,
  };
}

/** Why a champion is behind a need: their items, their assists as a support, or their kills. */
function evidence(context: Context, need: Need | undefined): EvidenceView[] {
  const { session, items, game, me } = context;
  const enemies = (game?.players ?? [])
    .filter((p) => p.team !== me?.team)
    .sort((a, b) => itemsGold(b.items, items) - itemsGold(a.items, items));
  return (need?.players ?? []).flatMap((p): EvidenceView[] => {
    const championId = session.championByKey(p.championKey);
    if (championId === null) return [];
    if (p.role === 'UTILITY') return [{ championId, value: p.assists, unit: 'assists', rank: null }];
    if (need?.kind === 'dive' || need?.kind === 'carry') {
      return [{ championId, value: p.kills, unit: 'kills', rank: null }];
    }
    return [
      {
        championId,
        value: Math.round(itemsGold(p.items, items)),
        unit: 'itemGold',
        rank: enemies.indexOf(p) + 1 || null,
      },
    ];
  });
}

function adviceView(
  context: Context,
  builds: readonly BuildVariant[],
  selected: BuildVariant | null,
  options: SituationalOption[],
): InGameAdviceView {
  const { session, items, owned, me, game, needs } = context;
  const stat = (id: ItemId) => session.itemStats.find((s) => s.itemId === id);
  const impact = (id: ItemId) => stat(id)?.winRateImpact ?? null;
  const games = (id: ItemId) => stat(id)?.games ?? null;
  const cost = (id: ItemId) => Math.round(goldToFinish([id], me?.items ?? [], items));
  const needOf = (kind: string) => needs.find((n) => n.kind === kind);
  const championIds = (kinds: readonly string[]) => [
    ...new Set(kinds.flatMap((kind) => evidence(context, needOf(kind)).map((e) => e.championId))),
  ];
  const wanted = options.filter(
    ({ itemId, need }) =>
      !hasItem(itemId, owned, items) && !(need === 'heal' && HAS_WOUNDS.some((id) => owned.has(id))),
  );
  const mine = selected ? myItems(context, selected) : [];
  const inBuild = mine.find((id) => !hasItem(id, owned, items));
  const secondPair = (id: ItemId) =>
    finishedBoots(owned, items) !== null && (items.get(id)?.tags.includes('Boots') ?? false);

  const next = ((): InGameAdviceView['next'] => {
    const of = (itemId: ItemId, reason: NonNullable<InGameAdviceView['next']>['reason']) => ({
      itemId,
      cost: cost(itemId),
      impact: impact(itemId),
      games: games(itemId),
      reason,
      champions: evidence(context, needOf(reason)),
    });
    const pinned = session.pinnedItem;
    if (pinned !== null && !hasItem(pinned, owned, items) && !secondPair(pinned)) {
      const need = options.find((o) => o.itemId === pinned)?.need;
      return of(pinned, need ?? (mine.includes(pinned) ? 'build' : 'choice'));
    }
    if (!selected) return null;
    const starting = startingSet(selected);
    const support = SUPPORT_ITEM_IDS.some((id) => owned.has(id));
    if (!support && (game?.gameTimeS ?? 0) < START_UNTIL_S && starting?.items[0] !== undefined) {
      return of(starting.items[0], 'start');
    }
    /* The upgrade is free once the quest is done, so it goes before anything to pay for. */
    const upgrade = supportUpgrades(selected, session.itemStats, items)[0];
    if (upgrade && owned.has(QUEST_DONE) && myUpgrade(context) === null) {
      return { ...of(upgrade.itemId, 'quest'), cost: 0, impact: null };
    }
    const core = mine.slice(0, recommendedCore(selected.core, selected.games)?.items.length ?? 0);
    const coreBought = core.filter((id) => hasItem(id, owned, items)).length;
    /* The first need jumps the queue once the first core purchase is done. */
    const urgent = wanted[0];
    if (urgent && coreBought >= 1) return of(urgent.itemId, urgent.need);
    return inBuild === undefined ? null : of(inBuild, 'build');
  })();

  const askedIn = (build: BuildVariant) => has(build, options);
  const best = [...builds].sort(
    (a, b) => askedIn(b).length - askedIn(a).length || (winRate(b) ?? 0) - (winRate(a) ?? 0),
  )[0];
  const ownItems = selected ? askedIn(selected) : [];
  const followed = !best || askedIn(best).length <= ownItems.length;
  const shown = followed ? selected : best;
  const partner =
    me && game?.players.find((p) => p.team === me.team && !p.isMe && p.role === partnerRole(me));

  return {
    next,
    partnerId: partner ? session.championByKey(partner.championKey) : null,
    buildNext:
      inBuild === undefined || !next || inBuild === next.itemId
        ? null
        : { itemId: inBuild, cost: cost(inBuild) },
    noControlWard: !owned.has(CONTROL_WARD),
    situational: wanted.map(({ itemId, need }) => ({
      itemId,
      need,
      impact: impact(itemId),
      games: games(itemId),
      cost: cost(itemId),
      championIds: championIds([need]),
      selected: next?.itemId === itemId,
    })),
    fits:
      shown && options.length > 0
        ? {
            key: shown.key,
            items: askedIn(shown),
            ownItems,
            total: options.length,
            followed,
            championIds: championIds(
              options.filter((o) => askedIn(shown).includes(o.itemId)).map((o) => o.need),
            ),
          }
        : null,
  };
}

function boardView({ session, items, me }: Context, game: LiveGame): InGameBoardView {
  const myTeam = me?.team ?? 'ORDER';
  const last = (kinds: readonly string[]) =>
    game.events.filter((e) => kinds.includes(e.kind) && e.team !== null).sort((a, b) => b.timeS - a.timeS)[0];
  const taken = (kinds: readonly string[]) => {
    const event = last(kinds);
    return event ? { timeS: event.timeS, ours: event.team === myTeam } : null;
  };
  const dragons = game.events.filter((e) => e.kind === 'dragon' && e.team !== null);
  const ours = dragons.filter((e) => e.team === myTeam).length;
  const objectives: InGameBoardView['objectives'] = nextObjectives(game.events, game.gameTimeS).map(
    ({ kind, inS }) => ({
      kind,
      inS,
      atS: Math.round(game.gameTimeS) + inS,
      taken: kind === 'baron' ? taken(['baron']) : null,
      souls: kind === 'dragon' && dragons.length > 0 ? { ours, theirs: dragons.length - ours } : null,
    }),
  );
  const herald = taken(['herald']);
  if (herald) objectives.push({ kind: 'herald', inS: null, atS: null, taken: herald, souls: null });
  return {
    lanes: laneGold(game, items).map((lane) => ({
      role: lane.role,
      mine: lane.mine && session.championByKey(lane.mine.championKey),
      theirs: lane.theirs && session.championByKey(lane.theirs.championKey),
      mineGold: lane.mineGold,
      theirGold: lane.theirGold,
      isMe: lane.mine?.isMe ?? false,
    })),
    history: [...session.history],
    marks: game.events.flatMap((event) =>
      event.team === null ? [] : [{ timeS: event.timeS, kind: event.kind, ours: event.team === myTeam }],
    ),
    objectives,
  };
}

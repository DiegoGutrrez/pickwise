/*
 * The in-game view model (in-game-design.md) from the session: the build against what I carry, what this
 * game asks for, and the board.
 */
import { isCompelling, type Need, type NeedKind } from '../../domain/advice';
import { recommendedCore } from '../../domain/builds';
import { buildFocus, buildItems } from '../../domain/focus';
import {
  finishedBoots,
  goldToFinish,
  hasItem,
  itemsGold,
  laneGold,
  myPartner,
  myPlayer,
  hasObjectiveTimes,
  nextObjectives,
} from '../../domain/in-game';
import { HAS_WOUNDS } from '../../domain/item-effects';
import { itemGroups } from '../../domain/item-groups';
import { hasCompanion } from '../../domain/jungle-item';
import type { LiveGame, LivePlayer } from '../../domain/live';
import { SUPPORT_ITEM_IDS } from '../../domain/personal';
import { answersOf, type Situational } from '../../domain/situational';
import { QUEST_DONE, startingSet, SUPPORT_UPGRADES, supportUpgrades } from '../../domain/support-item';
import { magicShare, usualDamage, usualDamageByChampion } from '../../domain/threat';
import type { BuildVariant, ItemId, ItemInfo } from '../../domain/types';
import type {
  EvidenceView,
  InGameAdviceView,
  InGameBoardView,
  InGameBuildView,
  InGamePlanView,
  InGameSkillsView,
  InGameView,
  TeamDamageView,
} from '../../../shared/contract';
import type { InGameSession } from '../in-game/in-game-session';
import { companionViews, groupsView, scopeOf, upgradeView } from './build-view';
import { winRate } from './champ-select-view';

const CONTROL_WARD: ItemId = 2055;
/** 🧪 The impact of an item shows from this many games: with 50 it can be 10 points off (D-154). */
const MIN_IMPACT_GAMES = 500;
/** The game time until which missing the starting items still means "buy them". */
const START_UNTIL_S = 90;

type Items = ReadonlyMap<ItemId, ItemInfo>;

interface Context {
  session: InGameSession;
  items: Items;
  game: LiveGame | null;
  me: LivePlayer | null;
  owned: ReadonlySet<ItemId>;
  needs: readonly Need[];
}

export function presentInGame(session: InGameSession, items: Items): InGameView {
  const game = session.game;
  const me = game && myPlayer(game);
  const context: Context = {
    session,
    items,
    game,
    me,
    owned: new Set(me?.items.map((item) => item.itemId)),
    needs: game && me ? session.needs : [],
  };
  const builds = session.builds ?? [];
  const selected = session.selected;
  const asks = selected && session.ask(selected);
  return {
    gameTimeS: game?.gameTimeS ?? null,
    paused: session.paused,
    championId: session.championId,
    scope: session.buildFilters && {
      role: session.role,
      tier: session.buildFilters.tier,
      region: session.buildFilters.region,
    },
    itemScope: scopeOf(session.itemFilters),
    loading: session.loading,
    builds: builds.map((build) => buildView(build, items)),
    selectedBuildKey: selected?.key ?? null,
    plan: selected && asks ? planView(context, selected, asks) : null,
    skills: selected ? skillsView(context, selected) : null,
    advice: game && me ? adviceView(context, builds, selected, asks) : null,
    itemGroups: selected ? groupsOf(context, selected) : [],
    board: game ? boardView(context, game) : loadingBoard(),
  };
}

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
  damage: { ours: null, theirs: null },
});

/** The items of a build that answer what this game asks for. */
const itemsForGame = (build: BuildVariant, asks: Situational | null) =>
  asks ? answersOf(buildItems(build), asks.options, asks) : [];

function buildView(build: BuildVariant, items: Items): InGameBuildView {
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
    focus: buildFocus(build, items),
    byGameLength: lengths && {
      short: length(lengths.under25),
      mid: length(lengths.from25to35),
      long: length(lengths.over35),
    },
  };
}

const myUpgrade = ({ owned }: Context) => SUPPORT_UPGRADES.find((id) => owned.has(id)) ?? null;

/** The upgrades to choose from; none once I have taken one (D-143). */
function upgradesOf(context: Context, build: BuildVariant) {
  const { session, items, owned } = context;
  if (myUpgrade(context) !== null) return [];
  return supportUpgrades(build, session.itemStats, items).map((option, index) =>
    upgradeView(option, index === 0 && owned.has(QUEST_DONE) ? 'next' : 'later'),
  );
}

/** I have my starting item, or it is too late to ask for it: a jungle companion goes away once grown. */
const isStarted = ({ game, owned, items }: Context, starting: ItemId | undefined): boolean =>
  (game?.gameTimeS ?? 0) >= START_UNTIL_S ||
  SUPPORT_ITEM_IDS.some((id) => owned.has(id)) ||
  hasCompanion(owned) ||
  (starting !== undefined && hasItem(starting, owned, items));

function groupsOf({ session, items, owned }: Context, build: BuildVariant) {
  const groups = itemGroups(build, session.itemStats, items, { boots: finishedBoots(owned, items) === null });
  return groupsView(groups, items, (id) => hasItem(id, owned, items));
}

/** The enemy ahead of the rest who makes a need, if there is one. */
function becauseOf({ session, needs }: Context, use: NeedKind | null) {
  const fed = needs.find((n) => n.kind === use)?.fed ?? null;
  const championId = fed && session.championByKey(fed.championKey);
  return fed && championId !== null ? { championId, kills: fed.kills, deaths: fed.deaths } : null;
}

function planView(context: Context, build: BuildVariant, asks: Situational): InGamePlanView {
  const { items, owned, game } = context;
  const starting = startingSet(build);
  const core = recommendedCore(build.core, build.games);
  const bought = (id: ItemId) => hasItem(id, owned, items);
  const { order } = asks;
  const own = order.path;
  const coreIds = own.slice(0, order.coreSize);
  const next = coreIds.find((id) => !bought(id)) ?? asks.open?.pick;
  const coreDone = coreIds.every(bought);
  const slots = asks.slots.map(({ slot, options: list, own: ownId, pick, before }) => ({
    slot,
    state:
      pick === null && ownId !== null
        ? ('bought' as const)
        : coreDone && slot === asks.open?.slot
          ? ('next' as const)
          : ('later' as const),
    options: list.map(({ itemId, stats, situational }) => {
      const planned = own.indexOf(itemId) - order.coreSize + 4;
      const recommended = itemId === pick;
      const use = recommended ? asks.need(itemId, before) : null;

      return {
        itemId,
        winRate: stats ? winRate(stats) : null,
        /* A share of the whole build says nothing beside the shares of this place. */
        pickRate: situational ? null : (stats?.pickRate ?? null),
        own: itemId === ownId,
        laterSlot: planned > slot ? planned : null,
        situational,
        recommended,
        use,
        because: becauseOf(context, use),
        gamePoints: game ? Math.round(asks.fit(itemId, before).points * 10) / 10 : null,
        bought: bought(itemId),
        next: recommended && itemId === next,
      };
    }),
  }));
  const startItems = new Map<ItemId, number>();
  for (const id of starting?.items ?? []) startItems.set(id, (startItems.get(id) ?? 0) + 1);
  return {
    start: {
      items: [...startItems].map(([itemId, count]) => ({ itemId, count })),
      winRate: starting ? winRate(starting) : null,
      bought: isStarted(context, starting?.items[0]),
    },
    upgrades: upgradesOf(context, build),
    companions: isStarted(context, starting?.items[0]) ? [] : companionViews(build),
    core: {
      items: coreIds.map((itemId) => {
        const boots = asks.boots?.pick === itemId ? asks.boots : null;
        return {
          itemId,
          state: bought(itemId)
            ? ('bought' as const)
            : itemId === next
              ? ('next' as const)
              : ('later' as const),
          use: boots?.need ?? null,
          because: becauseOf(context, boots?.need ?? null),
          insteadOf: boots?.own ?? null,
        };
      }),
      winRate: core && order.ownCore ? winRate(core) : null,
    },
    slots,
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

/** Why a champion is behind a need: the gold in their items, a support's assists, or an ally's kills. */
function evidence(context: Context, need: Need | undefined): EvidenceView[] {
  const { session, items, game, me } = context;
  const enemies = (game?.players ?? [])
    .filter((p) => p.team !== me?.team)
    .sort((a, b) => itemsGold(b.items, items) - itemsGold(a.items, items));
  return (need?.players ?? []).flatMap((p): EvidenceView[] => {
    const championId = session.championByKey(p.championKey);
    if (championId === null) return [];
    const { deaths } = p;
    if (p.role === 'UTILITY') return [{ championId, value: p.assists, unit: 'assists', deaths, rank: null }];
    if (need?.kind === 'carry' || need?.kind === 'mages') {
      return [{ championId, value: p.kills, unit: 'kills', deaths, rank: null }];
    }
    return [
      {
        championId,
        value: Math.round(itemsGold(p.items, items)),
        unit: 'itemGold',
        deaths,
        rank: enemies.indexOf(p) + 1 || null,
      },
    ];
  });
}

function adviceView(
  context: Context,
  builds: readonly BuildVariant[],
  selected: BuildVariant | null,
  asks: Situational | null,
): InGameAdviceView {
  const { session, items, owned, me, game } = context;
  const { needs } = context;
  const stat = (id: ItemId) => session.itemStats.find((s) => s.itemId === id);
  /* The source has boots in a handful of games, all lost more than won: that says nothing (D-154). */
  const isBoots = (id: ItemId) => items.get(id)?.tags.includes('Boots') ?? false;
  const known = (id: ItemId) => {
    const found = stat(id);
    return found && !isBoots(id) && found.games >= MIN_IMPACT_GAMES ? found : null;
  };
  const impact = (id: ItemId) => known(id)?.winRateImpact ?? null;
  const games = (id: ItemId) => known(id)?.games ?? null;
  const cost = (id: ItemId) => Math.round(goldToFinish([id], me?.items ?? [], items));
  const needOf = (kind: string) => needs.find((n) => n.kind === kind);
  const championIds = (kinds: readonly string[]) => [
    ...new Set(kinds.flatMap((kind) => evidence(context, needOf(kind)).map((e) => e.championId))),
  ];
  const options = asks?.options ?? [];
  const wanted = options.filter(
    ({ itemId, need, early }) =>
      !hasItem(itemId, owned, items) && !(need === 'heal' && early && HAS_WOUNDS.some((id) => owned.has(id))),
  );
  const order = asks?.order;
  const mine = order?.path ?? [];
  const inBuild = mine.find((id) => !hasItem(id, owned, items));
  const secondPair = (id: ItemId) => finishedBoots(owned, items) !== null && isBoots(id);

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
      const need = options.find((o) => o.itemId === pinned)?.need ?? asks?.need(pinned);
      return of(pinned, need ?? (mine.includes(pinned) ? 'build' : 'choice'));
    }
    if (!selected) return null;
    const starting = startingSet(selected)?.items[0];
    if (starting !== undefined && !isStarted(context, starting)) return of(starting, 'start');
    /* The upgrade is free once the quest is done, so it goes before anything to pay for. */
    const upgrade = supportUpgrades(selected, session.itemStats, items)[0];
    if (upgrade && owned.has(QUEST_DONE) && myUpgrade(context) === null) {
      return { ...of(upgrade.itemId, 'quest'), cost: 0, impact: null };
    }
    const core = mine.slice(0, order?.coreSize ?? 0);
    const coreBought = core.filter((id) => hasItem(id, owned, items)).length;
    const coreDone = coreBought === core.length;
    /* A strong need jumps the queue once the first core purchase is done. After the core, only the cheap
       anti-heal goes before the item recommended for the place (D-144). */
    const urgent = wanted.find(({ early, need }) => {
      const found = needOf(need);
      return early && coreBought >= 1 && (!coreDone || need === 'heal') && found && isCompelling(found);
    });
    if (urgent) return of(urgent.itemId, urgent.need);
    const open = asks?.open;
    if (asks && coreDone && open?.pick) {
      const own = open.pick === open.own ? 'build' : 'game';
      return of(open.pick, asks.need(open.pick, open.before) ?? own);
    }
    if (inBuild === undefined) return null;
    return of(inBuild, asks?.boots?.pick === inBuild ? asks.boots.need : 'build');
  })();

  const askedIn = (build: BuildVariant) => itemsForGame(build, asks);
  const best = [...builds].sort(
    (a, b) => askedIn(b).length - askedIn(a).length || (winRate(b) ?? 0) - (winRate(a) ?? 0),
  )[0];
  const ownItems = selected ? askedIn(selected) : [];
  const followed = !best || askedIn(best).length <= ownItems.length;
  const shown = followed ? selected : best;
  const strongest = [...(session.state?.allies ?? [])].sort((a, b) => b.power - a.power)[0];
  const partner = needOf('carry')?.players[0] ?? strongest?.player ?? (game && myPartner(game));

  return {
    next,
    magicShare: magicShare(session.state?.enemies ?? []),
    partnerId: partner ? session.championByKey(partner.championKey) : null,
    buildNext:
      inBuild === undefined || !next || inBuild === next.itemId
        ? null
        : { itemId: inBuild, cost: cost(inBuild) },
    noControlWard: session.role === 'UTILITY' && !owned.has(CONTROL_WARD),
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
              options
                .filter((o) => asks && answersOf(buildItems(shown), [o], asks).length > 0)
                .map((o) => o.need),
            ),
          }
        : null,
  };
}

/** From the champions, never from who is ahead: the user wants only that (D-158). */
function teamDamage(session: InGameSession, players: readonly LivePlayer[]): TeamDamageView | null {
  const keys = players.map((p) => p.championKey);
  const split = usualDamage(keys);
  return (
    split && {
      split,
      champions: usualDamageByChampion(keys).map(({ championKey, ...rest }) => ({
        championId: session.championByKey(championKey),
        ...rest,
      })),
    }
  );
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
  const next = hasObjectiveTimes(game) ? nextObjectives(game.events, game.gameTimeS) : [];
  const objectives: InGameBoardView['objectives'] = next.map(({ kind, inS }) => ({
    kind,
    inS,
    atS: Math.round(game.gameTimeS) + inS,
    taken: kind === 'baron' ? taken(['baron']) : null,
    souls: kind === 'dragon' && dragons.length > 0 ? { ours, theirs: dragons.length - ours } : null,
  }));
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
    damage: {
      ours: teamDamage(
        session,
        game.players.filter((p) => p.team === myTeam),
      ),
      theirs: teamDamage(
        session,
        game.players.filter((p) => p.team !== myTeam),
      ),
    },
  };
}

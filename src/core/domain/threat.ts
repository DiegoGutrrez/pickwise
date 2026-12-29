/*
 * How strong each player is and in which way (D-145), from what the game shows: the gold in the items they
 * carry, their level, the gold they have earned and not spent yet, their champion and their dragons. Kills
 * only count for the gold they give. 🧪 The figures are a first version, to be tuned in real games.
 */
import { championTraits, type ChampionClass, type ChampionTraits } from './champion-traits';
import { STAT_GOLD } from './focus';
import type { DragonType, LiveEvent, LiveGame, LivePlayer, LiveTeam } from './live';
import type { ItemId, ItemInfo } from './types';

type Items = ReadonlyMap<ItemId, ItemInfo>;
type Prices = Readonly<Record<string, number>>;

/** How much of what a champion is worth goes to damage. */
const DAMAGE_WEIGHT: Readonly<Record<ChampionClass, number>> = {
  marksman: 1,
  mage: 1,
  assassin: 1,
  fighter: 0.85,
  tank: 0.5,
  enchanter: 0.35,
};
/** What the champion alone counts for, in gold of damage items, and what each level adds. */
const CHAMPION_GOLD = 700;
const LEVEL_GOLD = 110;

/** Base health, armor and magic resist at level 1 and per level: melee champions have more. */
const MELEE_BASE = { health: [630, 105], armor: [36, 4.7], magicResist: [32, 2.05] } as const;
const RANGED_BASE = { health: [590, 100], armor: [24, 4.5], magicResist: [30, 1.3] } as const;
const isMelee = (kind: ChampionClass) => kind === 'fighter' || kind === 'tank' || kind === 'assassin';

/** 🧪 Gold earned, from what the scoreboard shows. The start, the income per second and what each thing gives. */
const INCOME = {
  start: 500,
  fromS: 65,
  perSecond: 2.04,
  creep: 20,
  kill: 300,
  assist: 90,
  support: 1.4,
} as const;
/** How much of the gold not seen in items counts, and at most: it may be in the inventory soon. */
const UNSPENT = { share: 0.6, most: 1500 } as const;

/** What each dragon of a team is worth to it. */
const PER_FIRE = 0.03;
const PER_HEXTECH = 0.015;
const PER_EARTH = 0.05;
const PER_WATER_HEAL = 0.04;
/** From this many dragons a team has the soul of the last one. */
const SOUL_AT = 4;

/** An enemy is ahead from this much more gold than the average of the other players. */
const AHEAD = 1.15;

const PHYSICAL_GOLD: Prices = {
  ...STAT_GOLD.physicalDamage,
  ...STAT_GOLD.crit,
  Lethality: STAT_GOLD.penetration.Lethality ?? 0,
  ArmorPenetrationPercent: STAT_GOLD.penetration.ArmorPenetrationPercent ?? 0,
};
const MAGIC_GOLD: Prices = {
  ...STAT_GOLD.magicDamage,
  MagicPenetration: STAT_GOLD.penetration.MagicPenetration ?? 0,
  MagicPenetrationPercent: STAT_GOLD.penetration.MagicPenetrationPercent ?? 0,
};
const SUSTAIN_GOLD: Prices = STAT_GOLD.lifeSteal;

/** One player, read as what they do to the others. */
export interface Threat {
  player: LivePlayer;
  traits: ChampionTraits;
  /** The gold in their items plus what they have earned and not shown yet. */
  gold: number;
  /** How much they can hurt, in gold of damage, by kind; `power` is the sum. */
  physical: number;
  magic: number;
  trueDamage: number;
  power: number;
  /** The part of `power` that comes from basic attacks, and from their critical strikes. */
  attacks: number;
  crits: number;
  /** How much they heal and shield, in the same gold. */
  healing: number;
  shielding: number;
  health: number;
  bonusHealth: number;
  armor: number;
  magicResist: number;
}

export interface Dragons {
  count: Partial<Record<DragonType, number>>;
  soul: DragonType | null;
}

export function dragonsOf(events: readonly LiveEvent[], team: LiveTeam): Dragons {
  const mine = events.filter((e) => e.kind === 'dragon' && e.team === team).sort((a, b) => a.timeS - b.timeS);
  const count: Dragons['count'] = {};
  for (const { dragon } of mine) if (dragon) count[dragon] = (count[dragon] ?? 0) + 1;
  return { count, soul: mine.length >= SOUL_AT ? (mine[SOUL_AT - 1]?.dragon ?? null) : null };
}
const NO_DRAGONS: Dragons = { count: {}, soul: null };

/** The gold a player has earned, as far as the scoreboard tells; null when it does not show the minions. */
export function earnedGold(player: LivePlayer, gameTimeS: number): number | null {
  if (player.creepScore === undefined) return null;
  const seconds = Math.max(0, gameTimeS - INCOME.fromS);
  const income = INCOME.perSecond * seconds * (player.role === 'UTILITY' ? INCOME.support : 1);
  const { creepScore, kills, assists } = player;
  return INCOME.start + income + creepScore * INCOME.creep + kills * INCOME.kill + assists * INCOME.assist;
}

export function readPlayer(
  player: LivePlayer,
  items: Items,
  { dragons = NO_DRAGONS, gameTimeS = 0 }: { dragons?: Dragons; gameTimeS?: number } = {},
): Threat {
  const traits = championTraits(player.championKey);
  const { kind } = traits;
  const stat = (key: string) =>
    player.items.reduce((sum, { itemId, count }) => sum + (items.get(itemId)?.stats[key] ?? 0) * count, 0);
  const goldOf = (prices: Prices) =>
    Object.entries(prices).reduce((all, [key, price]) => all + stat(key) * price, 0);
  const itemGold = player.items.reduce(
    (sum, { itemId, count }) => sum + (items.get(itemId)?.gold.total ?? 0) * count,
    0,
  );
  const unspent = Math.min(
    UNSPENT.most,
    Math.max(0, (earnedGold(player, gameTimeS) ?? 0) - itemGold) * UNSPENT.share,
  );

  const weight = DAMAGE_WEIGHT[kind];
  const inItems = { physical: goldOf(PHYSICAL_GOLD), magic: goldOf(MAGIC_GOLD) };
  /* Attack speed serves both kinds: it follows the rest of their damage. */
  const usual = CHAMPION_GOLD + LEVEL_GOLD * player.level + unspent;
  const speed = goldOf(STAT_GOLD.attackSpeed);
  const lean = inItems.physical + inItems.magic + usual;
  const speedMagic = (inItems.magic + usual * traits.magic) / lean;
  const buff = 1 + PER_FIRE * (dragons.count.fire ?? 0) + PER_HEXTECH * (dragons.count.hextech ?? 0);
  /* A tank with damage items does hurt: the items count more than the champion. */
  const itemWeight = (1 + weight) / 2;
  const physical =
    buff * (weight * usual * traits.physical + itemWeight * (inItems.physical + speed * (1 - speedMagic)));
  const magic = buff * (weight * usual * traits.magic + itemWeight * (inItems.magic + speed * speedMagic));
  const trueDamage = buff * weight * usual * traits.trueDamage;
  const power = physical + magic + trueDamage;

  const crit = Math.min(1, stat('FlatCritChanceMod'));
  const speedShare = Math.min(0.25, speed / Math.max(1, lean));
  const attacks = power * Math.min(0.95, traits.attacks + speedShare);
  const worth = CHAMPION_GOLD + LEVEL_GOLD * player.level + itemGold;
  const sustain = goldOf(SUSTAIN_GOLD) + goldOf(STAT_GOLD.healShield) * traits.heal;
  const base = isMelee(kind) ? MELEE_BASE : RANGED_BASE;
  const grown = ([first, each]: readonly [number, number]) => first + each * (player.level - 1);
  const tough = 1 + PER_EARTH * (dragons.count.earth ?? 0);
  const bonusHealth = stat('FlatHPPoolMod');
  return {
    player,
    traits,
    gold: itemGold + unspent,
    physical,
    magic,
    trueDamage,
    power,
    attacks,
    crits: attacks * crit,
    healing:
      worth * traits.heal * (1 + PER_WATER_HEAL * (dragons.count.water ?? 0)) +
      sustain +
      (dragons.soul === 'water' ? worth * 0.1 : 0),
    shielding:
      worth * traits.shield +
      goldOf(STAT_GOLD.healShield) * traits.shield +
      (dragons.soul === 'earth' ? worth * 0.15 : 0),
    health: grown(base.health) + bonusHealth,
    bonusHealth,
    armor: tough * (grown(base.armor) + stat('FlatArmorMod')),
    magicResist: tough * (grown(base.magicResist) + stat('FlatSpellBlockMod')),
  };
}

/** A game as I see it: me, my allies without me, and the enemies. */
export interface GameState {
  me: Threat;
  allies: Threat[];
  enemies: Threat[];
}

export function readGame(game: LiveGame, items: Items): GameState | null {
  const me = game.players.find((p) => p.isMe);
  if (!me) return null;
  const buffs = { ORDER: dragonsOf(game.events, 'ORDER'), CHAOS: dragonsOf(game.events, 'CHAOS') };
  const read = (player: LivePlayer) =>
    readPlayer(player, items, { dragons: buffs[player.team], gameTimeS: game.gameTimeS });
  return {
    me: read(me),
    allies: game.players.filter((p) => p.team === me.team && !p.isMe).map(read),
    enemies: game.players.filter((p) => p.team !== me.team).map(read),
  };
}

export const sumOf = (team: readonly Threat[], value: (threat: Threat) => number): number =>
  team.reduce((sum, threat) => sum + value(threat), 0);

/** Ahead of the rest of their team in gold, and not by dying. */
export function isAhead(threat: Threat, team: readonly Threat[]): boolean {
  const others = team.filter((t) => t !== threat);
  const average = others.length > 0 ? sumOf(others, (t) => t.gold) / others.length : 0;
  return threat.player.kills > threat.player.deaths && threat.gold >= AHEAD * average;
}

/** Shares of damage by kind, 0 to 1. */
export interface DamageSplit {
  physical: number;
  magic: number;
  true: number;
}

export interface ChampionDamage {
  championKey: string;
  /** Their part of the team's damage, 0 to 1. */
  share: number;
  split: DamageSplit;
}

/** What each champion of a team usually deals, from the champions alone, the most first (D-158). */
export function usualDamageByChampion(championKeys: readonly string[]): ChampionDamage[] {
  const team = championKeys.map((championKey) => ({ championKey, traits: championTraits(championKey) }));
  const total = team.reduce((sum, { traits }) => sum + DAMAGE_WEIGHT[traits.kind], 0);
  return team
    .map(({ championKey, traits }) => ({
      championKey,
      share: DAMAGE_WEIGHT[traits.kind] / total,
      split: { physical: traits.physical, magic: traits.magic, true: traits.trueDamage },
    }))
    .sort((a, b) => b.share - a.share);
}

/**
 * How a team's damage usually splits, from the champions alone: in champ select there are no items yet
 * (D-149). Null without champions.
 */
export function usualDamage(championKeys: readonly string[]): DamageSplit | null {
  const team = usualDamageByChampion(championKeys);
  if (team.length === 0) return null;
  const of = (kind: keyof DamageSplit) =>
    team.reduce((sum, { share, split }) => sum + share * split[kind], 0);
  return { physical: of('physical'), magic: of('magic'), true: of('true') };
}

/** The share of a team's damage that is magic, 0 to 1, true damage left out; null without players. */
export function magicShare(team: readonly Threat[]): number | null {
  const magic = sumOf(team, (t) => t.magic);
  const total = magic + sumOf(team, (t) => t.physical);
  return total > 0 ? magic / total : null;
}

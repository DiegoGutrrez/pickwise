/*
 * What an item is worth in this game (D-145), by its stats and effects, in points of win rate impact.
 *
 * The sources already say how good an item is with a build in an ordinary game. So here an item only gets
 * the difference: what it gives against these enemies minus what it would give against ordinary ones. In a
 * game like any other everything is close to 0 and the build stays as it is.
 *
 * What an item gives depends on what I carry: a second armor item adds less than the first.
 */
import { effectOf, HAS_WOUNDS } from './item-effects';
import { sumOf, type GameState, type Threat } from './threat';
import type { ItemId, ItemInfo } from './types';

type Items = ReadonlyMap<ItemId, ItemInfo>;

/** Why an item is worth more or less in a game than usual. */
export const REASONS = [
  'ad',
  'ap',
  'attacks',
  'crit',
  'heal',
  'shields',
  'tanks',
  'burst',
  'dive',
  'cc',
  'carry',
  'mages',
] as const;
export type Reason = (typeof REASONS)[number];

/**
 * 🧪 An ordinary enemy team: the average of 18,000 made-up teams of the five positions with the usual items
 * at levels 9, 13 and 17.
 */
export const ORDINARY = {
  physical: 0.56,
  magic: 0.42,
  trueDamage: 0.02,
  attacks: 0.42,
  heal: 0.13,
  shields: 0.1,
  burst: 0.3,
  dive: 0.19,
  cc: 0.38,
  /** Of my allies. */
  allyAttacks: 0.42,
  allyMagic: 0.42,
} as const;
const between = (low: number, high: number, value: number) => Math.min(high, Math.max(low, value));
/** By level, since these grow all game: up to level 9 with little more than the champion, then the items. */
const byLevel = (start: number, early: number, late: number) => (level: number) =>
  start + early * Math.min(8, level - 1) + late * Math.max(0, level - 9);
interface Body {
  health: number;
  armor: number;
  magicResist: number;
}
const bodyAt =
  (health: Growth, armor: Growth, magicResist: Growth) =>
  (level: number): Body => ({
    health: health(level),
    armor: armor(level),
    magicResist: magicResist(level),
  });
type Growth = (level: number) => number;
/** An ordinary enemy; the one in front, who takes most of the hits; and the one who deals the damage. */
export const ordinaryBody = bodyAt(byLevel(612, 124, 152), byLevel(30, 6.5, 10.7), byLevel(31, 2.1, 4.7));
const ORDINARY_FRONT = bodyAt(byLevel(612, 129, 180), byLevel(31, 7, 13.4), byLevel(31, 2.4, 7.3));
const ORDINARY_CARRY = bodyAt(byLevel(610, 114, 123), byLevel(30, 5.3, 8.2), byLevel(31, 1.7, 2));
export const ordinaryCrits = (level: number) => between(0, 0.2, (level - 4.5) * 0.015);

/** 🧪 What each thing is worth in points: the durability and damage it adds, and the size of a problem. */
const POINTS = {
  durability: 45,
  damage: 55,
  heal: 18,
  shields: 16,
  burst: 12,
  cc: 14,
  boost: 14,
  protect: 12,
} as const;
/**
 * No game makes an item worth more than about this, up or down: the figures of the sources still count.
 * Small values stay as they are and large ones flatten out.
 */
const MOST_POINTS = 7;
const flatten = (points: number) => MOST_POINTS * Math.tanh(points / MOST_POINTS);
/** Someone in my team already cuts healing: a second one adds less. */
const WOUNDS_IN_TEAM = 0.5;
/** A tank needs less help not to die at once. */
const BURST_NEED = { squishy: 1, fighter: 0.8, tank: 0.35 } as const;
/** Behind in gold, a cheaper item arrives in time: points per 1,000 gold when I have 40% less than them. */
const CHEAP_POINTS = 1.5;
const BEHIND_FULL = 0.4;
const USUAL_COST = 2800;
const FULL_TENACITY = 45;

/** How this enemy team is, in the terms of `ORDINARY`. */
export interface TeamProfile {
  physical: number;
  magic: number;
  trueDamage: number;
  attacks: number;
  crits: number;
  heal: number;
  shields: number;
  burst: number;
  dive: number;
  cc: number;
}

const FULL_TEAM = 5;
/** What a player is worth all together, to compare healing and shields with. */
const worth = (t: Threat) => 700 + 110 * t.player.level + t.gold;

export function profileOf(team: readonly Threat[]): TeamProfile {
  const power = sumOf(team, (t) => t.power);
  const all = sumOf(team, worth);
  if (!(power > 0)) return { ...ORDINARY, crits: 0 };
  const share = (value: (t: Threat) => number) => sumOf(team, value) / power;
  return {
    physical: share((t) => t.physical),
    magic: share((t) => t.magic),
    trueDamage: share((t) => t.trueDamage),
    attacks: share((t) => t.attacks),
    crits: share((t) => t.crits),
    heal: sumOf(team, (t) => t.healing) / all,
    shields: sumOf(team, (t) => t.shielding) / all,
    burst: share((t) => t.power * t.traits.burst),
    dive: share((t) => (t.traits.dives ? t.power : 0)),
    /* Control does not need gold: it counts by heads. */
    cc: sumOf(team, (t) => t.traits.crowdControl) / Math.max(FULL_TEAM, team.length),
  };
}

export interface ItemFit {
  /** What the item gains or loses in this game against an ordinary one. */
  points: number;
  /** Where it comes from; only the reasons that say something. */
  reasons: Partial<Record<Reason, number>>;
}
export const NO_FIT: ItemFit = { points: 0, reasons: {} };

type Damage = Pick<TeamProfile, 'physical' | 'magic' | 'trueDamage'>;
const taken = (body: Body, damage: Damage) =>
  (damage.physical / (1 + body.armor / 100) +
    damage.magic / (1 + body.magicResist / 100) +
    damage.trueDamage) /
  body.health;

/** How much longer I live with `after` than with `before`, as a logarithm: 0.1 is about 10% more. */
const longer = (before: Body, after: Body, damage: Damage) =>
  Math.log(taken(before, damage) / taken(after, damage));

/** How much more damage I do to a target once part of its armor or magic resist is ignored. */
const throughResistance = (resistance: number, percent: number, flat: number) =>
  Math.log((100 + resistance) / (100 + Math.max(0, resistance * (1 - percent) - flat)));

/**
 * What items are worth in this game. `have`: the items I will have by then, the carried ones and the ones
 * planned before this one.
 */
export function gameValue(state: GameState, items: Items) {
  const { me, allies, enemies } = state;
  const them = profileOf(enemies);
  const level = me.player.level;
  const enemyPower = sumOf(enemies, (t) => t.power);
  const alliedPower = sumOf([me, ...allies], (t) => t.power);
  /* When they are stronger, living longer is worth more. */
  const pressure = between(0.8, 1.3, alliedPower > 0 ? enemyPower / alliedPower : 1);
  const body = me.traits.kind;
  const need =
    body === 'tank' ? BURST_NEED.tank : body === 'fighter' ? BURST_NEED.fighter : BURST_NEED.squishy;
  const woundsInTeam = allies.some((t) => t.player.items.some(({ itemId }) => HAS_WOUNDS.includes(itemId)));

  /* Whoever kills in an instant goes for the ones who deal the damage; the rest mostly hit the front. */
  const focus = 0.25 + 0.6 * me.traits.burst;
  const bulk = (t: Threat) => t.health * (1 + (t.armor + t.magicResist) / 200);
  const allBulk = sumOf(enemies, bulk);
  const target = (t: Threat) =>
    (focus * t.power) / Math.max(1, enemyPower) + ((1 - focus) * bulk(t)) / Math.max(1, allBulk);
  /** Something about my targets, against the same about ordinary ones: 0 when they are alike. */
  const overUsual = (value: (body: Body) => number) =>
    sumOf(enemies, (t) => target(t) * value(t)) -
    (focus * value(ORDINARY_CARRY(level)) + (1 - focus) * value(ORDINARY_FRONT(level)));

  const allyPower = sumOf(allies, (t) => t.power);
  const alliedShare = (value: (t: Threat) => number, usual: number) =>
    allyPower > 0 ? sumOf(allies, value) / allyPower : usual;
  const best = Math.max(0, ...allies.map((t) => (allyPower > 0 ? t.power / allyPower : 0)));

  const theirGold = sumOf(enemies, (t) => t.gold) / Math.max(1, enemies.length);
  const behind =
    theirGold > 0 && me.player.role !== 'UTILITY'
      ? between(0, 1, (theirGold - me.gold) / theirGold / BEHIND_FULL)
      : 0;

  const stat = (id: ItemId, key: string) => items.get(id)?.stats[key] ?? 0;
  const sum = (ids: readonly ItemId[], key: string) => ids.reduce((all, id) => all + stat(id, key), 0);
  const carried = new Set(me.player.items.map(({ itemId }) => itemId));

  const fit = (id: ItemId, have: readonly ItemId[] = []): ItemFit => {
    if (enemies.length === 0) return NO_FIT;
    const effect = effectOf(id);
    const reasons: Partial<Record<Reason, number>> = {};
    const add = (reason: Reason, points: number) => {
      if (points !== 0) reasons[reason] = (reasons[reason] ?? 0) + points;
    };

    // ── Living longer: armor and magic resist against the damage they deal ──
    const planned = have.filter((other) => !carried.has(other));
    const now: Body = {
      health: me.health + sum(planned, 'FlatHPPoolMod'),
      armor: me.armor + sum(planned, 'FlatArmorMod'),
      magicResist: me.magicResist + sum(planned, 'FlatSpellBlockMod'),
    };
    const extra = (part: Partial<Body>) =>
      longer(now, { ...now, ...part }, them) - longer(now, { ...now, ...part }, ORDINARY);
    const living = POINTS.durability * pressure;
    const armor = stat(id, 'FlatArmorMod');
    const resist = stat(id, 'FlatSpellBlockMod');
    if (armor > 0) add('ad', living * extra({ armor: now.armor + armor }));
    if (resist > 0) add('ap', living * extra({ magicResist: now.magicResist + resist }));

    // ── Basic attacks and critical strikes ──
    const less = (part: number, share: number, usual: number) =>
      Math.log((1 - part * usual) / (1 - part * share));
    if (effect.lessAttacks) add('attacks', living * less(effect.lessAttacks, them.attacks, ORDINARY.attacks));
    if (effect.lessCrits) add('crit', living * less(effect.lessCrits, them.crits, ordinaryCrits(level)));

    // ── Dying at once, and control ──
    const magicPart = them.magic / Math.max(0.01, them.magic + them.physical);
    const saves = (effect.survive ?? 0) + (effect.surviveMagic ?? 0) * between(0, 1.4, magicPart / 0.43);
    const suddenly = them.burst - ORDINARY.burst;
    const saved = have.reduce(
      (all, other) => all + (effectOf(other).survive ?? 0) + (effectOf(other).surviveMagic ?? 0),
      0,
    );
    if (saves > 0) add('burst', (POINTS.burst * need * saves * suddenly * pressure) / (1 + saved));
    if (effect.shieldsTeam) add('burst', POINTS.burst * effect.shieldsTeam * suddenly * pressure);
    const frees = (effect.cleanse ?? 0) + stat(id, 'Tenacity') / FULL_TENACITY;
    const freed = have.reduce(
      (all, other) => all + (effectOf(other).cleanse ?? 0) + stat(other, 'Tenacity') / FULL_TENACITY,
      0,
    );
    if (frees > 0) add('cc', (POINTS.cc * frees * (them.cc - ORDINARY.cc)) / (1 + freed));

    // ── Healing and shields ──
    if (HAS_WOUNDS.includes(id) && !have.some((other) => HAS_WOUNDS.includes(other))) {
      add('heal', POINTS.heal * (woundsInTeam ? WOUNDS_IN_TEAM : 1) * (them.heal - ORDINARY.heal));
    }
    if (effect.cutsShields)
      add('shields', POINTS.shields * effect.cutsShields * (them.shields - ORDINARY.shields));

    // ── Their armor, magic resist and health, against my damage ──
    const through = (key: 'armor' | 'magicResist', percent: number, flat: number) =>
      POINTS.damage * overUsual((body) => throughResistance(body[key], percent, flat));
    const mix = me.physical + me.magic > 0 ? me.physical / (me.physical + me.magic) : 0.5;
    const armorPart = 1 - (1 - stat(id, 'ArmorPenetrationPercent') / 100) * (1 - (effect.shredArmor ?? 0));
    const magicResistPart =
      1 - (1 - stat(id, 'MagicPenetrationPercent') / 100) * (1 - (effect.shredMagicResist ?? 0));
    const lethality = stat(id, 'Lethality');
    const magicFlat = stat(id, 'MagicPenetration');
    if (armorPart > 0 || lethality > 0) {
      add('tanks', mix * through('armor', armorPart, lethality));
    }
    if (magicResistPart > 0 || magicFlat > 0) {
      add('tanks', (1 - mix) * through('magicResist', magicResistPart, magicFlat));
    }
    if (effect.healthDamage) {
      const more = overUsual((body) => body.health) / ORDINARY_FRONT(level).health;
      add('tanks', POINTS.damage * effect.healthDamage * between(-0.4, 0.8, more));
    }

    // ── My allies: whom the item helps, and how strong they are ──
    if (effect.boostsAttacks) {
      const share = alliedShare((t) => t.attacks, ORDINARY.allyAttacks);
      add('carry', POINTS.boost * effect.boostsAttacks * (share - ORDINARY.allyAttacks));
    }
    if (effect.boostsMagic) {
      const share = alliedShare((t) => t.magic, ORDINARY.allyMagic);
      add('mages', POINTS.boost * effect.boostsMagic * (share - ORDINARY.allyMagic));
    }
    if (effect.protects) {
      /* Worth it when they jump on us and we have someone to keep alive. */
      const someone = between(0.6, 1.5, best / 0.35);
      add('dive', POINTS.protect * effect.protects * (them.dive - ORDINARY.dive) * someone);
    }

    const cost = items.get(id)?.gold.total ?? USUAL_COST;
    const cheap = cost > 0 ? (behind * CHEAP_POINTS * (USUAL_COST - cost)) / 1000 : 0;
    const points = Object.values(reasons).reduce((all, value) => all + value, cheap);
    return { points: flatten(points), reasons };
  };
  return { fit };
}
export type GameValue = ReturnType<typeof gameValue>;

/*
 * What a game asks for (D-018, D-139, D-145): in what the enemy team, or mine, is far from an ordinary one,
 * and who makes it so. Which item answers it is in `situational.ts`. 🧪 The limits are a first version, to
 * be tuned in real games.
 */
import { ORDINARY, ordinaryBody, ordinaryCrits, profileOf, type Reason } from './game-value';
import { HAS_WOUNDS } from './item-effects';
import type { LivePlayer } from './live';
import { isAhead, sumOf, type GameState, type Threat } from './threat';
import type { BuildFocus, ItemId } from './types';

export type NeedKind = Reason;

/** 🧪 From where each thing is worth buying for: about one ordinary team in seven gets there. */
const LIMIT = {
  ad: 0.7,
  ap: 0.56,
  attacks: 0.53,
  heal: 0.2,
  shields: 0.17,
  burst: 0.46,
  dive: 0.33,
  cc: 0.5,
  carry: 0.53,
  mages: 0.58,
} as const;
/** Over what is ordinary at my level. */
const CRIT_OVER = 0.08;
const TOUGH_OVER = 0.1;
/** A single enemy ahead asks for it alone when they make this share of their team's damage. */
const FED_SHARE = 0.28;
/** What fades slowly does not blink: a need already there holds until this much of the way back. */
const HOLD = 0.25;
/** A need passes the one ahead of it only by more than this. */
const HOLD_WEIGHT = 0.5;
const MOST_WEIGHT = 6;
/** Who is named as the reason: up to these many, with at least this part of it. */
const MAX_NAMED = 3;
const NAMED_SHARE = 0.2;

export interface Need {
  kind: NeedKind;
  /** The champions behind it, the main one first: enemies, or allies for `carry` and `mages`. */
  players: LivePlayer[];
  /** Higher goes first: 1 is just enough to ask for it. */
  weight: number;
  /** The enemy who makes the need by being ahead in gold; null when it is the whole team. */
  fed: LivePlayer | null;
}

/** A need strong enough to buy for it before the core is done. */
export const isCompelling = ({ weight, fed }: Need): boolean => weight >= 2 || fed !== null;

/** One thing a game can ask for: how much there is, what is ordinary, from where it counts, and whose it is. */
interface Measure {
  kind: NeedKind;
  value: number;
  usual: number;
  limit: number;
  team: readonly Threat[];
  of: (threat: Threat) => number;
}

function measures({ me, allies, enemies }: GameState): Measure[] {
  const them = profileOf(enemies);
  const us = profileOf(allies);
  const level = me.player.level;
  const crits = ordinaryCrits(level);
  const usual = ordinaryBody(level);
  const mean = (value: (t: Threat) => number) => sumOf(enemies, value) / Math.max(1, enemies.length);
  const mix = me.power > 0 ? me.physical / Math.max(1, me.physical + me.magic) : 0.5;
  const toughness = (t: Threat) =>
    0.7 * (mix * (t.armor / usual.armor) + (1 - mix) * (t.magicResist / usual.magicResist)) +
    0.3 * (t.health / usual.health);
  const theirs = (kind: keyof typeof LIMIT, value: number, ordinary: number, of: Measure['of']): Measure => ({
    kind,
    value,
    usual: ordinary,
    limit: LIMIT[kind],
    team: enemies,
    of,
  });
  const ours = (kind: 'carry' | 'mages', value: number, ordinary: number, of: Measure['of']): Measure => ({
    ...theirs(kind, value, ordinary, of),
    team: allies,
  });
  return [
    theirs('ad', them.physical, ORDINARY.physical, (t) => t.physical),
    theirs('ap', them.magic, ORDINARY.magic, (t) => t.magic),
    theirs('attacks', them.attacks, ORDINARY.attacks, (t) => t.attacks),
    { ...theirs('attacks', them.crits, crits, (t) => t.crits), kind: 'crit', limit: crits + CRIT_OVER },
    theirs('heal', them.heal, ORDINARY.heal, (t) => t.healing),
    theirs('shields', them.shields, ORDINARY.shields, (t) => t.shielding),
    {
      kind: 'tanks',
      value: mean(toughness),
      usual: 1,
      limit: 1 + TOUGH_OVER,
      team: enemies,
      /* Only what they have over the usual makes them the reason. */
      of: (t) => Math.max(0, toughness(t) - 1),
    },
    theirs('burst', them.burst, ORDINARY.burst, (t) => t.power * t.traits.burst),
    theirs('dive', them.dive, ORDINARY.dive, (t) => (t.traits.dives ? t.power : 0)),
    theirs('cc', them.cc, ORDINARY.cc, (t) => t.traits.crowdControl),
    ours('carry', us.attacks, ORDINARY.allyAttacks, (t) => t.attacks),
    ours('mages', us.magic, ORDINARY.allyMagic, (t) => t.magic),
  ];
}

/** What one enemy ahead of the rest can ask for alone: their damage, or how they deal it. */
const BY_ONE: readonly NeedKind[] = ['ad', 'ap', 'burst'];

/**
 * What this game asks for, the most pressing first. `before` is what it asked for in the last reading, so
 * the needs do not come and go with every purchase.
 */
export function gameNeeds(state: GameState | null, before: readonly Need[] = []): Need[] {
  if (!state || state.enemies.length === 0) return [];
  const power = sumOf(state.enemies, (t) => t.power);
  const out = measures(state).flatMap(({ kind, value, usual, limit, team, of }): Need[] => {
    const held = before.some((n) => n.kind === kind);
    const slack = held ? HOLD : 0;
    const behind = [...team].filter((t) => of(t) > 0).sort((a, b) => of(b) - of(a));
    const total = sumOf(behind, of);
    const first = behind[0];
    const lone =
      team === state.enemies &&
      first &&
      isAhead(first, team) &&
      first.power / power >= FED_SHARE - 0.1 * slack
        ? first
        : null;
    const reach = (value - usual) / (limit - usual);
    /* One of them ahead of the rest is enough, as long as the team is not of the other kind. */
    const alone = lone !== null && BY_ONE.includes(kind) && reach >= 0.25 - slack;
    if (reach < 1 - slack && !alone) return [];
    return [
      {
        kind,
        players: behind
          .filter((t, index) => index === 0 || of(t) >= NAMED_SHARE * total)
          .slice(0, MAX_NAMED)
          .map((t) => t.player),
        weight: Math.min(MOST_WEIGHT, Math.max(1, reach)) + (lone ? 0.5 : 0),
        fed: lone?.player ?? null,
      },
    ];
  });
  /* The first need keeps its place unless another clearly passes it. */
  const place = (need: Need) => {
    const index = before.findIndex((n) => n.kind === need.kind);
    return index < 0 ? before.length : index;
  };
  const weight = (need: Need) => need.weight + (before.length > 0 && place(need) === 0 ? HOLD_WEIGHT : 0);
  return out.sort((a, b) => weight(b) - weight(a) || place(a) - place(b));
}

// ─── The item that answers each need ─────────────────────────────────────────────────────────────────

/** Support items worth buying before the build is done, for champions whose players buy them. */
export const ANSWERS: Readonly<Partial<Record<NeedKind, ItemId>>> = {
  burst: 3190, // Locket of the Iron Solari
  dive: 3109, // Knight's Vow
  cc: 3222, // Mikael's Blessing
  carry: 3504, // Ardent Censer
  mages: 6616, // Staff of Flowing Water
};

/** Grievous Wounds components: the one that fits the build. */
export const WOUND_ITEMS = { durability: 3076, magicDamage: 3916, physicalDamage: 3123 } as const;
export { HAS_WOUNDS };

export function woundItem(focus: BuildFocus): ItemId {
  const mine = focus.find(({ axis }) => axis in WOUND_ITEMS || axis === 'healShield');
  if (!mine || mine.axis === 'healShield') return WOUND_ITEMS.magicDamage;
  return WOUND_ITEMS[mine.axis as keyof typeof WOUND_ITEMS];
}

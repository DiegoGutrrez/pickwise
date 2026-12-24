/*
 * The rules behind *Buy next* (D-018, D-015): what the enemy team asks for, from the champions and what
 * they have done so far, and which item answers it. 🧪 The champion lists, thresholds and item choices are
 * a first version, to be tuned in real games.
 */
import type { LivePlayer } from './live';
import type { BuildFocus, ItemId } from './types';

export type NeedKind = 'heal' | 'burst' | 'dive' | 'cc' | 'carry' | 'engage' | 'damage';

const list = (names: string) => new Set(names.toLowerCase().split(' '));
const HEALERS = list(
  'Aatrox Briar DrMundo Fiddlesticks Illaoi Olaf Sona Soraka Swain Sylas Trundle Vladimir Warwick Yuumi',
);
const BURST = list(
  'Akali Diana Evelynn Fizz Katarina Khazix Leblanc Naafiri Qiyana Rengar Syndra Talon Veigar Zed',
);
const DIVERS = list(
  'Akali Camille Diana Hecarim Irelia JarvanIV Jax Kayn Khazix Kled Nocturne Rengar Talon Vi Viego Yasuo Yone Zac Zed',
);
const HARD_CC = list(
  'Alistar Amumu Ashe Blitzcrank Braum JarvanIV Leona Lissandra Malphite Malzahar Maokai Morgana Nautilus Ornn Rell Sejuani Skarner Thresh Veigar Vi Zac',
);
const CARRIES = list(
  'Aphelios Ashe Caitlyn Draven Ezreal Jinx Kaisa Kalista KogMaw Lucian MissFortune Nilah Samira Sivir Smolder Tristana Twitch Varus Vayne Xayah Yunara Zeri',
);

/** An enemy with this many more kills than deaths counts as a burst threat. */
export const FED_LEAD = 3;
/** How many champions of a kind make a need. */
const NEEDED = { heal: 1, burst: 1, dive: 2, cc: 3 } as const;

export interface Need {
  kind: NeedKind;
  /** The champions it answers: enemies, or my ADC for `carry`. */
  players: LivePlayer[];
  /** Higher goes first. */
  weight: number;
}

const is = (set: ReadonlySet<string>, player: LivePlayer) => set.has(player.championKey.toLowerCase());
const fed = (player: LivePlayer) => player.kills - player.deaths >= FED_LEAD;

/** What this game asks of my team, the most pressing first. */
export function gameNeeds(enemies: readonly LivePlayer[], partner: LivePlayer | null): Need[] {
  const out: Need[] = [];
  const add = (kind: NeedKind, players: LivePlayer[], weight: number) => {
    if (players.length > 0) out.push({ kind, players, weight });
  };
  const healers = enemies.filter((p) => is(HEALERS, p));
  if (healers.length >= NEEDED.heal) add('heal', healers, 3 + healers.length + healers.filter(fed).length);
  const burst = enemies.filter((p) => is(BURST, p) || fed(p));
  if (burst.length >= NEEDED.burst) add('burst', burst, 2 + burst.length + burst.filter(fed).length);
  const divers = enemies.filter((p) => is(DIVERS, p));
  if (divers.length >= NEEDED.dive) add('dive', divers, 1 + divers.length);
  const cc = enemies.filter((p) => is(HARD_CC, p));
  if (cc.length >= NEEDED.cc) add('cc', cc, cc.length);
  if (partner && is(CARRIES, partner)) add('carry', [partner], 1);
  return out.sort((a, b) => b.weight - a.weight);
}

// ─── The item that answers each need ─────────────────────────────────────────────────────────────────

/** Items that answer a need, whatever champion buys them. */
const ANSWERS: Readonly<Record<Exclude<NeedKind, 'heal'>, ItemId>> = {
  burst: 3190, // Locket of the Iron Solari
  dive: 3109, // Knight's Vow
  cc: 3222, // Mikael's Blessing
  carry: 3504, // Ardent Censer
  engage: 2065, // Shurelya's Battlesong
  damage: 4005, // Imperial Mandate
};

/** Grievous Wounds items: the one that fits the build. */
export const WOUND_ITEMS = { durability: 3076, magicDamage: 3916, physicalDamage: 3123 } as const;
/** Every completed or component item that already applies Grievous Wounds. */
export const HAS_WOUNDS: readonly ItemId[] = [3033, 3075, 3076, 3123, 3165, 3916, 6609];

export function woundItem(focus: BuildFocus): ItemId {
  const mine = focus.find(({ axis }) => axis in WOUND_ITEMS || axis === 'healShield');
  if (!mine || mine.axis === 'healShield') return WOUND_ITEMS.magicDamage;
  return WOUND_ITEMS[mine.axis as keyof typeof WOUND_ITEMS];
}

export interface SituationalOption {
  itemId: ItemId;
  need: NeedKind;
}

/**
 * The situational items worth showing: one per need of this game. `buys` says whether players of my champion
 * buy an item; anti-heal is offered anyway, since its components rarely show in the statistics.
 */
export function situationalOptions(
  needs: readonly Need[],
  focus: BuildFocus,
  buys: (itemId: ItemId) => boolean,
): SituationalOption[] {
  return needs.flatMap(({ kind }): SituationalOption[] => {
    if (kind === 'heal') return [{ itemId: woundItem(focus), need: kind }];
    const itemId = ANSWERS[kind];
    return buys(itemId) ? [{ itemId, need: kind }] : [];
  });
}

/** What an item is for, whether or not this game asks for it. */
export function itemUse(itemId: ItemId): NeedKind | null {
  if (HAS_WOUNDS.includes(itemId)) return 'heal';
  return ITEM_USES.get(itemId) ?? null;
}

const ITEM_USES: ReadonlyMap<ItemId, NeedKind> = new Map([
  [3190, 'burst'],
  [3109, 'dive'],
  [3222, 'cc'],
  [3504, 'carry'],
  [2065, 'engage'],
  [4005, 'damage'],
]);

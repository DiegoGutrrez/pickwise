import { recommendedCore } from '../../../core/domain/builds';
import type {
  Ability,
  BuildVariant,
  ChampionId,
  ChampionStats,
  Counts,
  ItemId,
  ItemOptionStats,
  ItemSetStats,
  ItemSlotStats,
  ItemStats,
  MatchupStats,
  Role,
  RuneId,
  RuneOptionStats,
  RuneSelection,
  SkillOrderStats,
  SpellPairStats,
  SynergyStats,
} from '../../../core/domain/types';
import type { BuildRow, ItemStatsRow, MatchupRow, SynergyRow, TierListRow } from './schemas';

/** Everything the source says about one champion's base stats, from rows that repeat it on every line. */
export interface Mapped<T> {
  rows: T[];
  subject?: ChampionStats;
  baseOf: Record<ChampionId, Counts>;
  /** The newest patch among the rows; rows from older patches are dropped (D-088, see `onNewestPatch`). */
  patch: string | null;
}

/** Blitz gives a win rate as a fraction and `wins` only on some rows: counts are what we keep (D-009). */
function winsFrom(games: number, fraction: number): number {
  return Math.round(games * fraction);
}

/** "16.24" > "16.23" > "15.9". Anything that does not parse sorts last. */
export function comparePatches(a: string, b: string): number {
  const parts = (patch: string) => patch.split('.').map((part) => Number.parseInt(part, 10));
  const left = parts(a);
  const right = parts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] ?? 0;
    const y = right[i] ?? 0;
    if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) ? (Number.isNaN(y) ? 0 : -1) : 1;
    if (x !== y) return x - y;
  }
  return 0;
}

export function newestPatch(rows: { patch: string }[]): string | null {
  let newest: string | null = null;
  for (const row of rows) if (newest === null || comparePatches(row.patch, newest) > 0) newest = row.patch;
  return newest;
}

/**
 * Only the rows on the newest patch (D-088). Blitz tops short lists up with rows of older patches, and the
 * patch filter must mean what it says.
 */
function onNewestPatch<T extends { patch: string }>(rows: T[]): { rows: T[]; patch: string | null } {
  const patch = newestPatch(rows);
  return { rows: rows.filter((row) => row.patch === patch), patch };
}

// ─── Tier list ───────────────────────────────────────────────────────────────────────────────────────

export function mapTierList(all: TierListRow[], role: Role): Mapped<ChampionStats> {
  const { rows, patch } = onNewestPatch(all);
  const mapped = rows.map((row): ChampionStats => {
    const stats: ChampionStats = {
      championId: row.champion_id,
      role,
      games: row.games,
      wins: winsFrom(row.games, row.win_rate),
    };
    if (row.pick_rate !== undefined && row.pick_rate !== null) stats.pickRate = row.pick_rate;
    if (row.champion_ban_rate !== undefined && row.champion_ban_rate !== null)
      stats.banRate = row.champion_ban_rate;
    return stats;
  });
  return { rows: mapped, baseOf: {}, patch };
}

// ─── Matchups and synergies ──────────────────────────────────────────────────────────────────────────

/** Matchups from the subject's point of view, on the newest patch only (D-088). */
export function mapMatchups(
  all: MatchupRow[],
  championId: ChampionId,
  role: Role,
  opponentRole: Role,
): Mapped<MatchupStats> {
  const { rows, patch } = onNewestPatch(all);
  const baseOf: Record<ChampionId, Counts> = {};
  const mapped = rows.map((row): MatchupStats => {
    baseOf[row.matchup_champion_id] = {
      games: row.enemy_champion_num_games,
      wins: winsFrom(row.enemy_champion_num_games, row.enemy_champion_win_rate),
    };
    return {
      championId,
      role,
      opponentId: row.matchup_champion_id,
      opponentRole,
      games: row.games,
      wins: row.wins,
    };
  });
  return { rows: mapped, baseOf, subject: subjectOf(rows, patch, championId, role), patch };
}

export function mapSynergies(
  all: SynergyRow[],
  championId: ChampionId,
  role: Role,
  allyRole: Role,
): Mapped<SynergyStats> {
  const { rows, patch } = onNewestPatch(all);
  const baseOf: Record<ChampionId, Counts> = {};
  const mapped = rows.map((row): SynergyStats => {
    baseOf[row.ally_champion_id] = {
      games: row.ally_champion_num_games,
      wins: winsFrom(row.ally_champion_num_games, row.ally_champion_win_rate),
    };
    return {
      championId,
      role,
      allyId: row.ally_champion_id,
      allyRole,
      games: row.games,
      wins: row.wins,
    };
  });
  return { rows: mapped, baseOf, subject: subjectOf(rows, patch, championId, role), patch };
}

/** The subject's own stats, from the first row on the newest patch. */
function subjectOf(
  rows: { patch: string; champion_num_games: number; champion_win_rate: number }[],
  patch: string | null,
  championId: ChampionId,
  role: Role,
): ChampionStats | undefined {
  const row = rows.find((candidate) => candidate.patch === patch);
  if (!row) return undefined;
  return {
    championId,
    role,
    games: row.champion_num_games,
    wins: winsFrom(row.champion_num_games, row.champion_win_rate),
  };
}

// ─── Item stats ──────────────────────────────────────────────────────────────────────────────────────

/** Only the overall rows: Blitz can also split by item slot or by opponent, and those are other queries. */
export function mapItemStats(rows: ItemStatsRow[], championId: ChampionId, role: Role): Mapped<ItemStats> {
  const overall = rows.filter((row) => isAll(row.item_slot) && isAll(row.match_up_champion_id));
  const mapped = overall.map((row): ItemStats => {
    const stats: ItemStats = {
      itemId: row.item_id,
      championId,
      role,
      games: row.num_games,
      wins: row.num_wins,
      // `wpa` is a fraction (-0.02 is two points lower than without the item).
      winRateImpact: row.wpa === undefined || row.wpa === null ? null : row.wpa * 100,
    };
    if (row.pick_rate !== undefined && row.pick_rate !== null) stats.pickRate = row.pick_rate;
    return stats;
  });
  return { rows: mapped, baseOf: {}, patch: newestPatch(overall) };
}

function isAll(value: string | number | null | undefined): boolean {
  return value === undefined || value === null || value === 'ALL';
}

// ─── Builds ──────────────────────────────────────────────────────────────────────────────────────────

export interface MappedBuilds {
  rows: BuildVariant[];
  patch: string | null;
  /** Variants dropped because their rune page could not be assembled. */
  skipped: string[];
}

export function mapBuilds(rows: BuildRow[], championId: ChampionId, role: Role): MappedBuilds {
  const variants: BuildVariant[] = [];
  const skipped: string[] = [];
  const keys = new Set<string>();

  for (const row of [...rows].sort((a, b) => b.games - a.games)) {
    const name = row.name_tags.length > 0 ? row.name_tags.join(' + ') : null;
    const key = uniqueKey(variantKey(row.name_tags), keys);
    const page = assembleRunePage(row);
    if (!page) {
      skipped.push(name ?? key);
      continue;
    }
    const core = row.coreItems.map(coreSet).sort(byGames);
    const mainCore = recommendedCore(core, row.games);
    const variant: BuildVariant = {
      key,
      source: 'blitz',
      championId,
      role,
      name,
      runes: page,
      runeOptions: runeOptions(row),
      spells: row.summonerSpells.map(spellPair).sort(byGames),
      skillOrders: row.skillOrders.map(skillOrder).sort(byGames),
      startingItems: row.startingItems.map(itemSet).sort(byGames),
      core,
      slots: mainCore ? slotsAfterCore(row, mainCore.items, role) : [],
      byGameLength: null,
      games: row.games,
      wins: row.wins,
    };
    if (row.situationalItems) {
      variant.situational = row.situationalItems
        .map(({ itemId, games, wins, averageIndex }) => ({ itemId, games, wins, averageIndex }))
        .sort(byGames);
    }
    if (row.pick_rate !== undefined && row.pick_rate !== null) variant.pickRate = row.pick_rate;
    variants.push(variant);
  }
  return { rows: variants, patch: newestPatch(rows), skipped };
}

/** `["Crit", "On-Hit"]` → `crit-on-hit`; no tags → `default`. Stable across patches. */
export function variantKey(tags: string[]): string {
  const slug = tags
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'default';
}

function uniqueKey(key: string, used: Set<string>): string {
  let candidate = key;
  for (let n = 2; used.has(candidate); n++) candidate = `${key}-${n}`;
  used.add(candidate);
  return candidate;
}

const byGames = (a: Counts, b: Counts): number => b.games - a.games;

function bestBy<T>(items: T[], score: (item: T) => number): T | undefined {
  let best: T | undefined;
  for (const item of items) if (best === undefined || score(item) > score(best)) best = item;
  return best;
}

function parseIds(text: string): ItemId[] {
  return text
    .split(',')
    .map((part) => Number.parseInt(part, 10))
    .filter((id) => Number.isInteger(id) && id > 0);
}

function pickRateOf(row: { pick_rate?: number | null | undefined }): { pickRate?: number } {
  return row.pick_rate === undefined || row.pick_rate === null ? {} : { pickRate: row.pick_rate };
}

function spellPair(row: BuildRow['summonerSpells'][number]): SpellPairStats {
  return {
    spells: row.summonerSpellIds,
    games: row.games,
    wins: row.wins,
    // Blitz always gives it for spells; a missing one is the variant's share by its own counts.
    pickRate: row.pick_rate ?? 0,
  };
}

function itemSet(row: {
  itemIds: ItemId[];
  games: number;
  wins: number;
  pick_rate?: number | null;
}): ItemSetStats {
  return { items: row.itemIds, games: row.games, wins: row.wins, ...pickRateOf(row) };
}

function coreSet(row: BuildRow['coreItems'][number]): ItemSetStats {
  return { items: parseIds(row.itemIds), games: row.games, wins: row.wins, ...pickRateOf(row) };
}

const ABILITIES: Record<number, Ability> = { 1: 'Q', 2: 'W', 3: 'E', 4: 'R' };

function skillOrder(row: BuildRow['skillOrders'][number]): SkillOrderStats {
  const sequence = row.skillOrder.map((value) => ABILITIES[value] as Ability);
  return {
    maxOrder: maxOrderOf(sequence),
    sequence,
    games: row.games,
    wins: row.wins,
    ...pickRateOf(row),
  };
}

/**
 * The order Q, W and E reach their fifth point in (R is not part of it): the level of the fifth point comes
 * first, and an ability that never gets there goes after the ones that do, by points spent.
 */
export function maxOrderOf(sequence: Ability[]): Ability[] {
  const basic: Ability[] = ['Q', 'W', 'E'];
  const stats = basic.map((ability) => {
    let points = 0;
    let maxedAt = Number.POSITIVE_INFINITY;
    let first = Number.POSITIVE_INFINITY;
    sequence.forEach((spent, index) => {
      if (spent !== ability) return;
      points += 1;
      first = Math.min(first, index);
      if (points === 5) maxedAt = index;
    });
    return { ability, points, maxedAt, first };
  });
  stats.sort((a, b) => a.maxedAt - b.maxedAt || b.points - a.points || a.first - b.first);
  return stats.map((entry) => entry.ability);
}

// ─── Items after the core ────────────────────────────────────────────────────────────────────────────

/**
 * The options for the 4th, 5th and 6th item, for the recommended core (D-090). Blitz gives, for a core, the sets of
 * items bought after it (one, two or three items, IDs sorted, not in buy order), so the order is rebuilt
 * along the most played path: the 4th item options are the single items; the 5th are the second item of the
 * pairs that hold the most played 4th item; the 6th, the third item of the triples that hold both. A bot
 * laner has a 7th place (D-148), from the sets of four; in other roles those are items bought after a sale.
 * `pickRate` is the share of the slot's options, not of all games.
 */
export function slotsAfterCore(row: BuildRow, core: ItemId[], role: Role): ItemSlotStats[] {
  const key = [...core].sort((a, b) => a - b).join(',');
  const after = row.itemsAfterCore[key];
  if (!after) return [];

  const path: ItemId[] = [];
  const slots: ItemSlotStats[] = [];
  const places = role === 'BOTTOM' ? ([4, 5, 6, 7] as const) : ([4, 5, 6] as const);
  for (const [index, slot] of places.entries()) {
    const sets = after[String(index + 1)] ?? [];
    const options = new Map<ItemId, Counts>();
    for (const set of sets) {
      if (set.itemIds.length !== index + 1) continue;
      const rest = withoutOnce(set.itemIds, path);
      if (!rest || rest.length !== 1) continue;
      const itemId = rest[0] as ItemId;
      const known = options.get(itemId) ?? { games: 0, wins: 0 };
      options.set(itemId, { games: known.games + set.games, wins: known.wins + set.wins });
    }
    if (options.size === 0) break;
    const total = [...options.values()].reduce((sum, option) => sum + option.games, 0);
    const list: ItemOptionStats[] = [...options.entries()]
      .map(([itemId, counts]) => ({
        itemId,
        ...counts,
        ...(total > 0 ? { pickRate: counts.games / total } : {}),
      }))
      .sort(byGames);
    slots.push({ slot, options: list });
    path.push((list[0] as ItemOptionStats).itemId);
  }
  return slots;
}

/** `items` without one copy of each of `remove`; null when `items` does not hold all of them. */
function withoutOnce(items: ItemId[], remove: ItemId[]): ItemId[] | null {
  const rest = [...items];
  for (const id of remove) {
    const at = rest.indexOf(id);
    if (at < 0) return null;
    rest.splice(at, 1);
  }
  return rest;
}

// ─── Runes ───────────────────────────────────────────────────────────────────────────────────────────

/** Where an option sits in `RuneSelection.runeIds`: 0 keystone, 1–3 the path's rows, 4–5 secondary, 6–8 shards. */
const KEYSTONE_SLOT = 0;
const SHARD_SLOTS = { offenseShard: 6, flexShard: 7, defenseShard: 8 } as const;

/** A rune row's `index` (0–4) as a position in the page. */
function slotOfIndex(index: number): number | null {
  return index >= 0 && index <= 4 ? index + 1 : null;
}

/**
 * Blitz gives stats per rune and slot, not whole pages, so the page is the most played rune of each slot:
 * the keystone, then the three rows of its path, then the secondary path (the one most taken for the first
 * secondary pick) with two different runes, then the three shards. Null when a slot has no data at all.
 */
export function assembleRunePage(row: BuildRow): RuneSelection | null {
  const keystone = bestBy(row.keystone, (entry) => entry.games);
  if (!keystone) return null;
  const primary = keystone.treeId;
  const runes = row.runes.filter((entry) => entry.treeId !== 0);

  const mostPlayed = (treeId: number, index: number, not?: RuneId): RuneId | null =>
    bestBy(
      runes.filter((entry) => entry.treeId === treeId && entry.index === index && entry.runeId !== not),
      (entry) => entry.games,
    )?.runeId ?? null;

  const rows = [0, 1, 2].map((index) => mostPlayed(primary, index));

  const secondaryGames = new Map<number, number>();
  for (const entry of runes) {
    if (entry.treeId === primary || (entry.index !== 3 && entry.index !== 4)) continue;
    secondaryGames.set(entry.treeId, (secondaryGames.get(entry.treeId) ?? 0) + entry.games);
  }
  const sub = bestBy([...secondaryGames.entries()], ([, games]) => games)?.[0];
  if (sub === undefined) return null;
  const first = mostPlayed(sub, 3);
  const second = first === null ? null : mostPlayed(sub, 4, first);

  const shards = [row.shards.offenseShard, row.shards.flexShard, row.shards.defenseShard].map(
    (list) => bestBy(list, (entry) => entry.games)?.shard_id ?? null,
  );

  const ids = [keystone.keystone_id, ...rows, first, second, ...shards];
  if (ids.some((id) => id === null)) return null;
  return { primaryStyleId: primary, subStyleId: sub, runeIds: ids as RuneId[] };
}

/**
 * Every rune the variant takes, for the rune editor (D-052), once per slot it can fill (`slot`). Rows of the
 * path the page is not built on are included: they are the variant's other keystones and paths.
 */
export function runeOptions(row: BuildRow): RuneOptionStats[] {
  const options: RuneOptionStats[] = [];
  const share = (games: number, pickRate: number | null | undefined) =>
    pickRate ?? (row.games > 0 ? Math.min(1, games / row.games) : 0);

  for (const entry of row.keystone) {
    options.push({
      runeId: entry.keystone_id,
      slot: KEYSTONE_SLOT,
      games: entry.games,
      wins: entry.wins,
      pickRate: share(entry.games, entry.pick_rate),
    });
  }
  for (const entry of row.runes) {
    const slot = slotOfIndex(entry.index);
    if (entry.treeId === 0 || slot === null) continue;
    options.push({
      runeId: entry.runeId,
      slot,
      games: entry.games,
      wins: entry.wins,
      pickRate: share(entry.games, entry.pick_rate),
    });
  }
  for (const [category, slot] of Object.entries(SHARD_SLOTS) as [keyof typeof SHARD_SLOTS, number][]) {
    for (const entry of row.shards[category]) {
      options.push({
        runeId: entry.shard_id,
        slot,
        games: entry.games,
        wins: entry.wins,
        pickRate: share(entry.games, entry.pick_rate),
      });
    }
  }
  return options;
}

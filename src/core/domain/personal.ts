/**
 * Personal data rules (architecture.md M8 and M9): which tier "my rank and above" means, and who my lane
 * opponent was in a finished game. Pure: no I/O, no imports outside the domain.
 */
import type {
  ChampionId,
  GameDetail,
  GameParticipant,
  ItemId,
  Rank,
  RankedQueue,
  Role,
  RankedTier,
  Tier,
  StoredGame,
} from './types';
import { TIERS } from './types';

// ─── Tier for the filters (D-003) ────────────────────────────────────────────────────────────────────

/** The tiers the MVP sources can answer (D-020): Blitz and lolalytics Diamond+, OP.GG Emerald+. */
export const DEFAULT_SUPPORTED_TIERS: readonly Tier[] = ['EMERALD_PLUS', 'DIAMOND_PLUS', 'MASTER_PLUS'];

/** What an unranked account gets: the project default (D-003). */
export const DEFAULT_TIER: Tier = 'DIAMOND_PLUS';

/** The "my rank and above" tier of a ranked tier, before it is clamped to what the sources support. */
function idealTier(tier: RankedTier): Tier {
  switch (tier) {
    case 'UNRANKED':
      return DEFAULT_TIER;
    case 'IRON':
    case 'BRONZE':
    case 'SILVER':
      return 'ALL';
    case 'GOLD':
    case 'PLATINUM':
      return 'PLATINUM_PLUS';
    case 'EMERALD':
      return 'EMERALD_PLUS';
    case 'DIAMOND':
    case 'MASTER':
    case 'GRANDMASTER':
    case 'CHALLENGER':
      return 'DIAMOND_PLUS';
  }
}

/**
 * The tier filter to use (D-003). A fixed setting is returned as it is. `fromRank` means "my rank and
 * above": the tier of my rank, clamped to what the sources support, which is the highest supported tier
 * that is not above it, or the lowest supported one when every supported tier is above it. An unranked
 * account gets Diamond+, the project default. `fromRank` never goes above Diamond+, because only one
 * source answers Master+; Master+ is a fixed setting only (D-062).
 */
export function tierForFilters(
  setting: 'fromRank' | Tier,
  rank: Rank | null,
  supported: readonly Tier[] = DEFAULT_SUPPORTED_TIERS,
): Tier {
  if (setting !== 'fromRank') return setting;
  const ideal = idealTier(rank?.tier ?? 'UNRANKED');
  const ordered = TIERS.filter((tier) => supported.includes(tier));
  const idealIndex = TIERS.indexOf(ideal);
  let chosen: Tier | undefined;
  for (const tier of ordered) {
    if (TIERS.indexOf(tier) <= idealIndex) chosen = tier;
  }
  return chosen ?? ordered[0] ?? ideal;
}

// ─── Lane opponent (D-024) ───────────────────────────────────────────────────────────────────────────

/**
 * The support quest items and their upgrades, which only supports hold in the first slots: the World Atlas
 * line (3865, 3866, 3867) and the upgrades (3869 Celestial Opposition, 3870 Dream Maker, 3871 Zaz'Zak's
 * Realmspike, 3876 Solstice Sleigh, 3877 Bloodsong). 🧪 (D-063): to review every season.
 */
export const SUPPORT_ITEM_IDS: readonly ItemId[] = [3865, 3866, 3867, 3869, 3870, 3871, 3876, 3877];

function hasSupportItem(player: GameParticipant): boolean {
  return player.items.some((item) => SUPPORT_ITEM_IDS.includes(item));
}

/** The support item wins over the client's role, which the history gets wrong at times (D-064). */
function playedSupport(player: GameParticipant): boolean {
  return hasSupportItem(player) || player.role === 'UTILITY';
}

const SMITE_SPELL_ID = 11;

/** Only the jungler takes Smite, and its upgrades keep the spell id (D-119). */
function hasSmite(player: GameParticipant): boolean {
  return player.spells.includes(SMITE_SPELL_ID);
}

/** My role in a finished game: the support item and Smite win over what the client says. */
function playedRole(player: GameParticipant): Role | null {
  if (playedSupport(player)) return 'UTILITY';
  return hasSmite(player) ? 'JUNGLE' : player.role;
}

function onlyOne<T>(items: T[]): T | null {
  return items.length === 1 ? (items[0] ?? null) : null;
}

/**
 * The enemy champion I laned against, or null when it cannot be told. The client's roles in the history
 * are unreliable (external-apis.md: two supports on one team, two `TOP` enemies), so the main signal is the
 * support item. 🧪 (D-064):
 * - Playing support (I hold a support item, or the client says `UTILITY`): the enemy with a support item.
 *   If several have one, the one the client calls `UTILITY`; if none has one, the only enemy the client
 *   calls `UTILITY`. Anything else is ambiguous: null.
 * - Playing jungle (I took Smite): the only enemy with Smite (D-119).
 * - Playing another role: the only enemy with my role, without a support item or Smite. Else null.
 * A wrong answer would corrupt "vs X: W-L", so an ambiguous game counts for nobody.
 */
export function laneOpponent(game: GameDetail): ChampionId | null {
  const me = game.participants.find((p) => p.participantId === game.myParticipantId);
  if (!me) return null;
  const enemies = game.participants.filter((p) => p.teamId !== me.teamId);

  if (playedSupport(me)) {
    const withItem = enemies.filter(hasSupportItem);
    const found =
      withItem.length <= 1
        ? (withItem[0] ?? onlyOne(enemies.filter((p) => p.role === 'UTILITY')))
        : onlyOne(withItem.filter((p) => p.role === 'UTILITY'));
    return found?.championId ?? null;
  }

  if (hasSmite(me)) return onlyOne(enemies.filter(hasSmite))?.championId ?? null;

  if (me.role === null) return null;
  const sameRole = enemies.filter((p) => p.role === me.role && !hasSupportItem(p) && !hasSmite(p));
  return onlyOne(sameRole)?.championId ?? null;
}

/**
 * The queues that count in "vs X: W-L" (D-085), the ones on Summoner's Rift where I choose my lane:
 * 400 Normal Draft, 420 Solo/Duo, 440 Flex, 480 Swiftplay, 490 Quickplay.
 */
export const RECORD_QUEUE_IDS: readonly number[] = [400, 420, 440, 480, 490];

/** Anything shorter is a remake, not a game (D-085). */
export const RECORD_MIN_DURATION_S = 300;

const RANKED_QUEUE_IDS: Record<RankedQueue, number> = { solo: 420, flex: 440 };

/** The ladder a game moves; null for a queue without one. */
export function rankedQueue(queueId: number): RankedQueue | null {
  if (queueId === RANKED_QUEUE_IDS.solo) return 'solo';
  return queueId === RANKED_QUEUE_IDS.flex ? 'flex' : null;
}

/** Whether a stored game counts in "vs X: W-L" for a role: a counted queue, not a remake, and me in that role. */
export function countsForRecord(
  game: Pick<StoredGame, 'queueId' | 'durationS' | 'role'>,
  role: Role,
): boolean {
  return (
    game.role === role && game.durationS >= RECORD_MIN_DURATION_S && RECORD_QUEUE_IDS.includes(game.queueId)
  );
}

/** A finished game as the local store keeps it (M7 `my_game`). `rankAfter` only when Pickwise saw it. */
export function toStoredGame(game: GameDetail, rankAfter: Rank | null = null): StoredGame | null {
  const me = game.participants.find((p) => p.participantId === game.myParticipantId);
  if (!me) return null;
  return {
    gameId: game.gameId,
    playedAt: game.playedAt,
    queueId: game.queueId,
    patch: game.patch,
    durationS: game.durationS,
    championId: me.championId,
    role: playedRole(me),
    win: me.win,
    laneOpponentId: laneOpponent(game),
    rankAfter,
    detail: game,
  };
}

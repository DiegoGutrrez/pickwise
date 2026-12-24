import type { z } from 'zod';
import type {
  Clock,
  Logger,
  MatchupQuery,
  QueryCapability,
  SourceCapabilities,
  StatsSourcePort,
  SynergyQuery,
  TierListQuery,
} from '../../../core/application/ports';
import type {
  ChampionId,
  ChampionInfo,
  ChampionStats,
  Counts,
  Filters,
  MatchupStats,
  Role,
  SourceDataset,
  SynergyStats,
} from '../../../core/domain/types';
import { SourceFormatError, UnsupportedQueryError } from '../common/errors';
import { structuralFingerprint } from '../common/fingerprint';
import { parseSourceData, type FetchLike } from '../common/http';
import {
  createChampionDirectory,
  POSITION_ARGUMENT,
  roleFromPosition,
  type ChampionDirectory,
} from './champions';
import { CompactParseError, parseCompact } from './compact';
import { createMcpClient, type McpClient, type McpToolResult } from './mcp';
import {
  laneMetaSchema,
  matchupGuideSchema,
  synergiesSchema,
  type LaneMeta,
  type MatchupGuide,
} from './schemas';

const SOURCE = 'opgg' as const;
const SCOPE = 'sources:opgg';

/**
 * What OP.GG's MCP can answer (phase 1): every query is **Emerald+ and global**,
 * whatever is asked, because its tools take no rank or region filter, and only the current patch. A request
 * for another tier or region is answered with these filters (the dataset's `effective` says so), never
 * silently as if they matched; the data service then only uses OP.GG as a fallback (M6).
 *
 * Not offered: role rates, build variants and item stats. Its tools do give builds, but not in the shape the
 * port asks for, and OP.GG is the last source in the default order (D-020).
 */
const EMERALD_WORLD: QueryCapability = {
  tiers: ['EMERALD_PLUS'],
  regions: ['WORLD'],
  fixedTier: 'EMERALD_PLUS',
  fixedRegion: 'WORLD',
  patches: 'current',
};

export const OPGG_CAPABILITIES: SourceCapabilities = {
  queries: {
    tierList: EMERALD_WORLD,
    matchups: EMERALD_WORLD,
    synergies: EMERALD_WORLD,
  },
};

/** The filters every OP.GG answer really has. */
const EFFECTIVE: Filters = { tier: 'EMERALD_PLUS', region: 'WORLD', patch: null };

/**
 * The matchup guide returns the champion's full list of lane matchups whatever opponent it is given (checked
 * live, 2026-12-21: the same 45 rows for two opponents), but it needs one. This is the first one that is not
 * the subject itself, per role.
 */
const GUIDE_OPPONENTS: Record<Role, [string, string]> = {
  UTILITY: ['THRESH', 'NAUTILUS'],
  BOTTOM: ['JINX', 'ASHE'],
  MIDDLE: ['AHRI', 'ZED'],
  TOP: ['GAREN', 'DARIUS'],
  JUNGLE: ['LEE_SIN', 'VIEGO'],
};

export interface OpggSourceOptions {
  appVersion: string;
  logger: Logger;
  /** The champion list (`StaticDataPort.champions`, English): OP.GG names champions, not IDs. */
  champions: () => Promise<readonly ChampionInfo[]>;
  clock?: Clock;
  /** Injected in tests, or an already built client. */
  fetch?: FetchLike;
  client?: McpClient;
  endpoint?: string;
  timeoutMs?: number;
}

/** The OP.GG MCP as a statistics source: tier list, lane matchups and duos. Calibration 0. */
export function createOpggSource(options: OpggSourceOptions): StatsSourcePort {
  const { logger } = options;
  const clock: Clock = options.clock ?? { now: () => new Date() };
  const client =
    options.client ??
    createMcpClient({
      appVersion: options.appVersion,
      logger,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.endpoint ? { endpoint: options.endpoint } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    });
  const clientApp = `Pickwise/${options.appVersion}`;

  const directory = async (): Promise<ChampionDirectory> =>
    createChampionDirectory(await options.champions());

  function dataset<T>(
    requested: Filters,
    rows: T[],
    extra: { subject?: ChampionStats | undefined; baseOf?: Record<ChampionId, Counts> } = {},
  ): SourceDataset<T> {
    const result: SourceDataset<T> = {
      source: SOURCE,
      requested: { ...requested },
      effective: { ...EFFECTIVE },
      fetchedAt: clock.now().toISOString(),
      calibration: 0,
      rows,
      baseOf: extra.baseOf ?? {},
    };
    if (extra.subject) result.subject = extra.subject;
    return result;
  }

  /** One role's champions with their base stats (`lol_list_lane_meta_champions`). */
  async function laneMeta(
    role: Role,
    champions: ChampionDirectory,
    call: McpClient['callTool'] = client.callTool,
  ): Promise<ChampionStats[]> {
    const position = POSITION_ARGUMENT[role];
    const result = await call('lol_list_lane_meta_champions', {
      position,
      desired_output_fields: [
        `data.positions.${position}[].{champion,tier,rank,win_rate,pick_rate,ban_rate,play,win,kda,role_rate}`,
      ],
      client_app: clientApp,
    });
    const meta: LaneMeta = parseCompactText(result, laneMetaSchema);
    const rows = meta.data.positions[position];
    if (!rows) {
      throw new SourceFormatError(
        SOURCE,
        `No ${position} list in the lane meta`,
        structuralFingerprint(meta),
        [`data.positions.${position}: missing`],
      );
    }
    const stats: ChampionStats[] = [];
    const unknown: string[] = [];
    for (const row of rows) {
      const championId = champions.idOf(row.champion);
      if (championId === undefined) {
        unknown.push(row.champion);
        continue;
      }
      stats.push({
        championId,
        role,
        games: row.play,
        wins: row.win,
        pickRate: row.pick_rate,
        banRate: row.ban_rate,
      });
    }
    warnUnknown('tier list', unknown);
    return stats;
  }

  function warnUnknown(what: string, names: string[]): void {
    if (names.length > 0) {
      logger.warn(SCOPE, `skipped champions that are not in the static data (${what})`, { names });
    }
  }

  function baseCounts(stats: ChampionStats[], wanted: Iterable<ChampionId>): Record<ChampionId, Counts> {
    const byChampion = new Map(stats.map((row) => [row.championId, row]));
    const baseOf: Record<ChampionId, Counts> = {};
    for (const id of wanted) {
      const row = byChampion.get(id);
      if (row) baseOf[id] = { games: row.games, wins: row.wins };
    }
    return baseOf;
  }

  return {
    id: SOURCE,
    capabilities: OPGG_CAPABILITIES,

    async getTierList(q: TierListQuery): Promise<SourceDataset<ChampionStats>> {
      const champions = await directory();
      return dataset(q.filters, await laneMeta(q.role, champions));
    },

    async getMatchups(q: MatchupQuery): Promise<SourceDataset<MatchupStats>> {
      const opponentRole = q.opponentRole ?? q.role;
      if (opponentRole !== q.role) {
        throw new UnsupportedQueryError(
          SOURCE,
          'matchups',
          `only lane matchups (${q.role} against ${opponentRole})`,
        );
      }
      const champions = await directory();
      const subjectArgument = champions.argumentOf(q.championId);
      if (subjectArgument === undefined) {
        throw new UnsupportedQueryError(
          SOURCE,
          'matchups',
          `champion ${q.championId} is not in the static data`,
        );
      }
      const [first, second] = GUIDE_OPPONENTS[q.role];
      const call = client.callsOfOneQuery();
      const [guideResult, meta] = await Promise.all([
        call('lol_get_lane_matchup_guide', {
          position: POSITION_ARGUMENT[q.role],
          my_champion: subjectArgument,
          opponent_champion: first === subjectArgument ? second : first,
          client_app: clientApp,
        }),
        laneMeta(q.role, champions, call),
      ]);
      const guide = parseGuide(guideResult);
      if (guide.data.summary.id !== q.championId) {
        throw new SourceFormatError(
          SOURCE,
          'The matchup guide is for another champion',
          structuralFingerprint(guide),
          [`data.summary.id: expected ${q.championId}, got ${guide.data.summary.id}`],
        );
      }

      const rows: MatchupStats[] = guide.data.counters.map((row) => ({
        championId: q.championId,
        role: q.role,
        opponentId: row.champion_id,
        opponentRole: q.role,
        games: row.play,
        wins: row.win,
      }));
      const own = guide.data.summary.positions.find((position) => roleFromPosition(position.name) === q.role);
      const subject: ChampionStats | undefined = own
        ? {
            championId: q.championId,
            role: q.role,
            games: own.stats.play,
            wins: Math.round(own.stats.play * own.stats.win_rate),
            ...(own.stats.pick_rate === undefined ? {} : { pickRate: own.stats.pick_rate }),
            ...(own.stats.ban_rate === undefined ? {} : { banRate: own.stats.ban_rate }),
          }
        : meta.find((row) => row.championId === q.championId);
      return dataset(q.filters, rows, {
        subject,
        baseOf: baseCounts(meta, new Set(rows.map((row) => row.opponentId))),
      });
    },

    async getSynergies(q: SynergyQuery): Promise<SourceDataset<SynergyStats>> {
      if (q.role === q.allyRole) {
        throw new UnsupportedQueryError(SOURCE, 'synergies', `a ${q.role} has no ${q.allyRole} ally`);
      }
      const champions = await directory();
      const subjectArgument = champions.argumentOf(q.championId);
      if (subjectArgument === undefined) {
        throw new UnsupportedQueryError(
          SOURCE,
          'synergies',
          `champion ${q.championId} is not in the static data`,
        );
      }
      const call = client.callsOfOneQuery();
      const [result, ownMeta, allyMeta] = await Promise.all([
        call('lol_get_champion_synergies', {
          champion: subjectArgument,
          my_position: POSITION_ARGUMENT[q.role],
          synergy_position: POSITION_ARGUMENT[q.allyRole],
          desired_output_fields: [
            'data.synergies[].{champion_name,synergy_champion_name,synergy_position,play,win,win_rate,score,score_rank}',
          ],
          client_app: clientApp,
        }),
        laneMeta(q.role, champions, call),
        laneMeta(q.allyRole, champions, call),
      ]);
      const answer = parseCompactText(result, synergiesSchema);

      const rows: SynergyStats[] = [];
      const unknown: string[] = [];
      for (const row of answer.data.synergies) {
        if (champions.idOf(row.champion_name) !== q.championId) {
          throw new SourceFormatError(
            SOURCE,
            'The synergies are for another champion',
            structuralFingerprint(answer),
            [`champion_name: expected champion ${q.championId}, got ${row.champion_name}`],
          );
        }
        const allyRole = roleFromPosition(row.synergy_position);
        if (allyRole !== q.allyRole) {
          throw new SourceFormatError(
            SOURCE,
            'The synergies are for another position',
            structuralFingerprint(answer),
            [`synergy_position: expected ${q.allyRole}, got ${row.synergy_position}`],
          );
        }
        const allyId = champions.idOf(row.synergy_champion_name);
        if (allyId === undefined) {
          unknown.push(row.synergy_champion_name);
          continue;
        }
        rows.push({
          championId: q.championId,
          role: q.role,
          allyId,
          allyRole: q.allyRole,
          games: row.play,
          wins: row.win,
        });
      }
      warnUnknown('synergies', unknown);
      return dataset(q.filters, rows, {
        subject: ownMeta.find((row) => row.championId === q.championId),
        baseOf: baseCounts(allyMeta, new Set(rows.map((row) => row.allyId))),
      });
    },
  };
}

/** The matchup guide is JSON in the first text block. */
function parseGuide(result: McpToolResult): MatchupGuide {
  let data: unknown;
  try {
    data = JSON.parse(result.texts[0] ?? '');
  } catch (cause) {
    throw new SourceFormatError(SOURCE, 'The matchup guide is not JSON', undefined, [], { cause });
  }
  return parseSourceData(SOURCE, matchupGuideSchema, data);
}

/** The compact text of the first block, parsed and checked against `schema`. */
export function parseCompactText<S extends z.ZodType>(result: McpToolResult, schema: S): z.output<S> {
  let root;
  try {
    root = parseCompact(result.texts[0] ?? '').root;
  } catch (cause) {
    if (!(cause instanceof CompactParseError)) throw cause;
    throw new SourceFormatError(
      SOURCE,
      'The response is not OP.GG compact text',
      structuralFingerprint({ classes: cause.declarations }),
      [cause.message],
      { cause },
    );
  }
  return parseSourceData(SOURCE, schema, root);
}

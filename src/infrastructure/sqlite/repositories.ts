import {
  cacheKeyToString,
  type CachedDataset,
  type CacheKey,
  type ChampionListsRepo,
  type Clock,
  type DatasetCacheRepo,
  type GamesRepo,
  type Logger,
  type NoteKey,
  type NotesRepo,
  type RankRepo,
  type SeenRank,
  type SettingsRepo,
  type SourceHealthRepo,
} from '../../core/application/ports';
import { samePlace } from '../../core/domain/idle';
import { RECORD_MIN_DURATION_S, RECORD_QUEUE_IDS } from '../../core/domain/personal';
import { applySettingsPatch, defaultSettings } from '../../core/domain/settings';
import type {
  ChampionId,
  ChampionListEntry,
  GameDetail,
  GameId,
  HealthCheck,
  HealthProblem,
  HealthStatus,
  MatchupNote,
  Rank,
  RankedQueue,
  RankSnapshot,
  Role,
  Settings,
  SettingsPatch,
  SourceDataset,
  SourceId,
  QueryKind,
  StoredGame,
  StoredGameSummary,
} from '../../core/domain/types';
import { selectAll, selectOne, transaction, type Database } from './database';

/*
 * The repository ports on SQLite (architecture.md M7). `node:sqlite` is synchronous, so every method does
 * its work at once and hands back a settled promise; the ports are async because other adapters are.
 * The schema is in `migrations.ts`.
 */

const LOG_SCOPE = 'sqlite';

/** Runs `work` and turns whatever it throws into a rejected promise, as an async method would. */
function settle<T>(work: () => T): Promise<T> {
  try {
    return Promise.resolve(work());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

/** Parses stored JSON; null (and a warning) when the text is damaged, so one bad row never breaks a list. */
function parseJson<T>(text: string, logger: Logger | undefined, what: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    logger?.warn(LOG_SCOPE, `Ignoring a row with damaged JSON in ${what}`);
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ─── Settings ────────────────────────────────────────────────────────────────────────────────────────

/**
 * One row per top-level section. What is stored is merged over the defaults one level deep on every read,
 * so a setting added in a later version shows up with its default and an unreadable section falls back to
 * its defaults instead of failing.
 */
export class SqliteSettingsRepo implements SettingsRepo {
  constructor(
    private readonly db: Database,
    private readonly logger?: Logger,
  ) {}

  get(): Promise<Settings> {
    return settle(() => this.read());
  }

  update(patch: SettingsPatch): Promise<Settings> {
    return settle(() =>
      transaction(this.db, () => {
        const next = applySettingsPatch(this.read(), patch) as unknown as Record<string, unknown>;
        const write = this.db.prepare(
          'INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json',
        );
        for (const [key, value] of Object.entries(patch)) {
          if (value !== undefined) write.run(key, JSON.stringify(next[key]));
        }
        return this.read();
      }),
    );
  }

  private read(): Settings {
    const defaults = defaultSettings();
    const known = defaults as unknown as Record<string, unknown>;
    const stored: Record<string, unknown> = {};
    for (const row of selectAll<{ key: string; value_json: string }>(
      this.db,
      'SELECT key, value_json FROM settings',
    )) {
      if (!(row.key in known)) continue; // a section this version no longer has
      const value = parseJson<unknown>(row.value_json, this.logger, `settings.${row.key}`);
      // A section must have the same shape as its default (an object, or a plain value).
      if (value !== null && isPlainObject(value) === isPlainObject(known[row.key])) stored[row.key] = value;
    }
    return applySettingsPatch(defaults, stored);
  }
}

// ─── Personal lists, notes ─────────────────────────────────────────────────────────────────────────────

interface ChampionListRow {
  champion_id: number;
  list: 'hidden' | 'penalized' | 'favorite';
}

export class SqliteChampionListsRepo implements ChampionListsRepo {
  constructor(private readonly db: Database) {}

  all(): Promise<ChampionListEntry[]> {
    return settle(() =>
      selectAll<ChampionListRow>(
        this.db,
        'SELECT champion_id, list FROM champion_list ORDER BY champion_id',
      ).map((row): ChampionListEntry => ({ championId: row.champion_id, list: row.list })),
    );
  }

  set(entry: ChampionListEntry | { championId: ChampionId; list: null }): Promise<void> {
    return settle(() => {
      if (entry.list === null) {
        this.db.prepare('DELETE FROM champion_list WHERE champion_id = ?').run(entry.championId);
        return;
      }
      this.db
        .prepare(
          'INSERT INTO champion_list (champion_id, list) VALUES (?, ?) ON CONFLICT (champion_id) DO UPDATE SET list = excluded.list',
        )
        .run(entry.championId, entry.list);
    });
  }
}

interface NoteRow {
  my_champion_id: number | null;
  vs_champion_id: number;
  text: string;
  updated_at: string;
}

export class SqliteNotesRepo implements NotesRepo {
  constructor(private readonly db: Database) {}

  all(): Promise<MatchupNote[]> {
    return settle(() =>
      selectAll<NoteRow>(
        this.db,
        'SELECT my_champion_id, vs_champion_id, text, updated_at FROM matchup_note ORDER BY vs_champion_id, my_champion_id',
      ).map((row) => ({
        myChampionId: row.my_champion_id,
        vsChampionId: row.vs_champion_id,
        text: row.text,
        updatedAt: row.updated_at,
      })),
    );
  }

  set(note: MatchupNote): Promise<void> {
    return settle(() => {
      // Replacing through the unique index keeps one note per key, including the "any of mine" one.
      this.db
        .prepare(
          'INSERT OR REPLACE INTO matchup_note (my_champion_id, vs_champion_id, text, updated_at) VALUES (?, ?, ?, ?)',
        )
        .run(note.myChampionId, note.vsChampionId, note.text, note.updatedAt);
    });
  }

  remove(key: NoteKey): Promise<void> {
    return settle(() => {
      // IS compares NULL with NULL, which = does not.
      this.db
        .prepare('DELETE FROM matchup_note WHERE my_champion_id IS ? AND vs_champion_id = ?')
        .run(key.myChampionId, key.vsChampionId);
    });
  }
}

// ─── Last seen rank ──────────────────────────────────────────────────────────────────────────────────

export class SqliteRankRepo implements RankRepo {
  constructor(
    private readonly db: Database,
    private readonly logger?: Logger,
  ) {}

  latest(queue: RankedQueue): Promise<SeenRank | null> {
    return settle(() => this.readLatest(queue));
  }

  record(queue: RankedQueue, seen: SeenRank): Promise<void> {
    return settle(() => {
      const last = this.readLatest(queue);
      const json = JSON.stringify(seen.rank);
      if (last && samePlace(last.rank, seen.rank)) {
        this.db
          .prepare(
            `UPDATE rank_history SET rank_json = ?, seen_at = ?
             WHERE id = (SELECT MAX(id) FROM rank_history WHERE queue = ?)`,
          )
          .run(json, seen.seenAt, queue);
        return;
      }
      this.db
        .prepare('INSERT INTO rank_history (queue, rank_json, since_at, seen_at) VALUES (?, ?, ?, ?)')
        .run(queue, json, seen.seenAt, seen.seenAt);
    });
  }

  history(queue: RankedQueue): Promise<RankSnapshot[]> {
    return settle(() =>
      selectAll<{ rank_json: string; since_at: string }>(
        this.db,
        'SELECT rank_json, since_at FROM rank_history WHERE queue = ? ORDER BY id',
        queue,
      ).flatMap((row) => {
        const rank = parseJson<Rank>(row.rank_json, this.logger, 'rank_history');
        return rank ? [{ rank, at: row.since_at }] : [];
      }),
    );
  }

  private readLatest(queue: RankedQueue): SeenRank | null {
    const row = selectOne<{ rank_json: string; seen_at: string }>(
      this.db,
      'SELECT rank_json, seen_at FROM rank_history WHERE queue = ? ORDER BY id DESC LIMIT 1',
      queue,
    );
    if (!row) return null;
    const rank = parseJson<Rank>(row.rank_json, this.logger, 'rank_history');
    return rank ? { rank, seenAt: row.seen_at } : null;
  }
}

// ─── Games ───────────────────────────────────────────────────────────────────────────────────────────

interface GameRow {
  game_id: number;
  played_at: string;
  queue_id: number;
  patch: string;
  duration_s: number;
  champion_id: number;
  role: Role | null;
  win: number;
  lane_opponent_id: number | null;
  rank_after_json: string | null;
  detail_json: string;
}

export class SqliteGamesRepo implements GamesRepo {
  constructor(
    private readonly db: Database,
    private readonly logger?: Logger,
  ) {}

  upsert(game: StoredGame): Promise<void> {
    return settle(() => {
      this.db
        .prepare(
          `INSERT INTO my_game (game_id, played_at, queue_id, patch, duration_s, champion_id, role, win,
                                lane_opponent_id, rank_after_json, detail_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (game_id) DO UPDATE SET
             played_at = excluded.played_at, queue_id = excluded.queue_id, patch = excluded.patch,
             duration_s = excluded.duration_s, champion_id = excluded.champion_id, role = excluded.role,
             win = excluded.win, lane_opponent_id = excluded.lane_opponent_id,
             rank_after_json = excluded.rank_after_json, detail_json = excluded.detail_json`,
        )
        .run(
          game.gameId,
          game.playedAt,
          game.queueId,
          game.patch,
          game.durationS,
          game.championId,
          game.role,
          game.win ? 1 : 0,
          game.laneOpponentId,
          game.rankAfter ? JSON.stringify(game.rankAfter) : null,
          JSON.stringify(game.detail),
        );
    });
  }

  has(id: GameId): Promise<boolean> {
    return settle(
      () => selectOne(this.db, 'SELECT 1 AS present FROM my_game WHERE game_id = ?', id) !== null,
    );
  }

  recent(limit: number): Promise<StoredGame[]> {
    return settle(() => {
      // A negative LIMIT means "no limit" in SQLite; the port says "up to limit".
      const count = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
      const games: StoredGame[] = [];
      for (const row of selectAll<GameRow>(
        this.db,
        'SELECT * FROM my_game ORDER BY played_at DESC, game_id DESC LIMIT ?',
        count,
      )) {
        const game = this.toGame(row);
        if (game) games.push(game);
      }
      return games;
    });
  }

  summaries(): Promise<StoredGameSummary[]> {
    return settle(() =>
      selectAll<Omit<GameRow, 'detail_json'>>(
        this.db,
        `SELECT game_id, played_at, queue_id, patch, duration_s, champion_id, role, win, lane_opponent_id,
                rank_after_json
         FROM my_game ORDER BY played_at DESC, game_id DESC`,
      ).map((row) => this.toSummary(row)),
    );
  }

  matchupRecord(q: {
    role: Role;
    myChampionId?: ChampionId;
    vsChampionId: ChampionId;
  }): Promise<{ wins: number; losses: number }> {
    return settle(() => {
      const row = selectOne<{ wins: number | null; losses: number | null }>(
        this.db,
        `SELECT SUM(win) AS wins, SUM(1 - win) AS losses FROM my_game
         WHERE lane_opponent_id = ? AND (? IS NULL OR champion_id = ?)
           AND role = ? AND duration_s >= ?
           AND queue_id IN (${RECORD_QUEUE_IDS.map(() => '?').join(', ')})`,
        q.vsChampionId,
        q.myChampionId ?? null,
        q.myChampionId ?? null,
        q.role,
        RECORD_MIN_DURATION_S,
        ...RECORD_QUEUE_IDS,
      );
      return { wins: row?.wins ?? 0, losses: row?.losses ?? 0 };
    });
  }

  private toGame(row: GameRow): StoredGame | null {
    const detail = parseJson<GameDetail>(row.detail_json, this.logger, 'my_game.detail');
    return detail ? { ...this.toSummary(row), detail } : null;
  }

  private toSummary(row: Omit<GameRow, 'detail_json'>): StoredGameSummary {
    const rankAfter = row.rank_after_json
      ? parseJson<Rank>(row.rank_after_json, this.logger, 'my_game.rank_after')
      : null;
    return {
      gameId: row.game_id,
      playedAt: row.played_at,
      queueId: row.queue_id,
      patch: row.patch,
      durationS: row.duration_s,
      championId: row.champion_id,
      role: row.role,
      win: row.win === 1,
      laneOpponentId: row.lane_opponent_id,
      rankAfter,
    };
  }
}

// ─── Source data cache and health ────────────────────────────────────────────────────────────────────

export class SqliteDatasetCacheRepo implements DatasetCacheRepo {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly logger?: Logger,
  ) {}

  get<T>(key: CacheKey): Promise<CachedDataset<T> | null> {
    return settle(() => {
      const row = selectOne<{ stored_at: string; payload_json: string }>(
        this.db,
        'SELECT stored_at, payload_json FROM cache_dataset WHERE key = ?',
        cacheKeyToString(key),
      );
      if (!row) return null;
      // A damaged row is a cache miss: the data service fetches it again and overwrites it.
      const dataset = parseJson<SourceDataset<T>>(row.payload_json, this.logger, 'cache_dataset');
      return dataset ? { dataset, storedAt: row.stored_at } : null;
    });
  }

  put<T>(key: CacheKey, dataset: SourceDataset<T>): Promise<void> {
    return settle(() => {
      this.db
        .prepare(
          `INSERT INTO cache_dataset (key, source, kind, patch, fetched_at, stored_at, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET
             source = excluded.source, kind = excluded.kind, patch = excluded.patch,
             fetched_at = excluded.fetched_at, stored_at = excluded.stored_at,
             payload_json = excluded.payload_json`,
        )
        .run(
          cacheKeyToString(key),
          key.source,
          key.kind,
          key.filters.patch,
          dataset.fetchedAt,
          this.clock.now().toISOString(),
          JSON.stringify(dataset),
        );
    });
  }

  prune(before: string): Promise<void> {
    return settle(() => {
      this.db.prepare('DELETE FROM cache_dataset WHERE stored_at < ?').run(before);
    });
  }
}

interface HealthRow {
  source: SourceId;
  kind: QueryKind;
  checked_at: string;
  status: HealthStatus;
  fingerprint: string | null;
  problems_json: string;
  correlation: number | null;
  games: number | null;
}

export class SqliteSourceHealthRepo implements SourceHealthRepo {
  constructor(
    private readonly db: Database,
    private readonly logger?: Logger,
  ) {}

  record(check: HealthCheck): Promise<void> {
    return settle(() => {
      this.db
        .prepare(
          `INSERT INTO source_health (source, kind, checked_at, status, fingerprint, problems_json, correlation, games)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          check.source,
          check.kind,
          check.checkedAt,
          check.status,
          check.fingerprint,
          JSON.stringify(check.problems),
          check.correlation,
          check.games,
        );
    });
  }

  prune(before: string): Promise<void> {
    return settle(() => {
      this.db
        .prepare(
          `DELETE FROM source_health WHERE checked_at < ? AND id NOT IN (
             SELECT id FROM (
               SELECT id, ROW_NUMBER() OVER (PARTITION BY source, kind ORDER BY checked_at DESC, id DESC) AS rank
               FROM source_health
             ) WHERE rank = 1
           )`,
        )
        .run(before);
    });
  }

  latest(): Promise<HealthCheck[]> {
    return settle(() =>
      // The newest per source and kind; among equal times, the one recorded last.
      this.toChecks(
        selectAll<HealthRow>(
          this.db,
          `SELECT source, kind, checked_at, status, fingerprint, problems_json, correlation, games FROM (
             SELECT *, ROW_NUMBER() OVER (PARTITION BY source, kind ORDER BY checked_at DESC, id DESC) AS rank
             FROM source_health
           ) WHERE rank = 1 ORDER BY source, kind`,
        ),
      ),
    );
  }

  history(source: SourceId): Promise<HealthCheck[]> {
    return settle(() =>
      this.toChecks(
        selectAll<HealthRow>(
          this.db,
          `SELECT source, kind, checked_at, status, fingerprint, problems_json, correlation, games
           FROM source_health WHERE source = ? ORDER BY checked_at, id`,
          source,
        ),
      ),
    );
  }

  private toChecks(rows: HealthRow[]): HealthCheck[] {
    const checks: HealthCheck[] = [];
    for (const row of rows) {
      const problems = parseJson<HealthProblem[]>(row.problems_json, this.logger, 'source_health.problems');
      if (!problems) continue;
      checks.push({
        source: row.source,
        kind: row.kind,
        checkedAt: row.checked_at,
        status: row.status,
        fingerprint: row.fingerprint,
        problems,
        correlation: row.correlation,
        games: row.games,
      });
    }
    return checks;
  }
}

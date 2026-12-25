/**
 * Numbered migrations (architecture.md M7). The schema version lives in SQLite's `user_version`, so a
 * database is at version N when migrations 1 to N have run. Each migration runs in its own transaction
 * together with the version bump; running them again on an up-to-date database does nothing.
 *
 * Rules for adding one: append a new entry with the next number, never edit one that has shipped. Dates
 * are ISO 8601 text, booleans are 0 or 1, JSON columns hold what the domain types serialize to.
 */
export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
      -- Settings: one row per top-level section of Settings ('filters', 'sources', ...). Missing rows and
      -- missing keys fall back to the defaults in the domain.
      CREATE TABLE settings (
        key        TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      ) STRICT;

      -- Mapped source responses, one row per cache key (cacheKeyToString). fetched_at is the source's own
      -- timestamp; stored_at is when Pickwise wrote the row.
      CREATE TABLE cache_dataset (
        key          TEXT PRIMARY KEY,
        source       TEXT NOT NULL,
        kind         TEXT NOT NULL,
        patch        TEXT,
        fetched_at   TEXT NOT NULL,
        stored_at    TEXT NOT NULL,
        payload_json TEXT NOT NULL
      ) STRICT;

      -- D-022: one row per health check run.
      CREATE TABLE source_health (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        source        TEXT NOT NULL,
        kind          TEXT NOT NULL,
        checked_at    TEXT NOT NULL,
        status        TEXT NOT NULL CHECK (status IN ('ok', 'warning', 'broken', 'blocked')),
        fingerprint   TEXT,
        problems_json TEXT NOT NULL,
        correlation   REAL,
        games         INTEGER
      ) STRICT;
      CREATE INDEX source_health_by_source ON source_health (source, kind, checked_at, id);

      -- D-012: hidden, penalized or favorite; a champion is in at most one list.
      CREATE TABLE champion_list (
        champion_id INTEGER PRIMARY KEY,
        list        TEXT NOT NULL CHECK (list IN ('hidden', 'penalized', 'favorite'))
      ) STRICT;

      -- Notes per matchup. my_champion_id NULL means "any of my champions", so uniqueness goes through an
      -- expression index (NULLs are all different in a plain UNIQUE constraint).
      CREATE TABLE matchup_note (
        my_champion_id INTEGER,
        vs_champion_id INTEGER NOT NULL,
        text           TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      ) STRICT;
      CREATE UNIQUE INDEX matchup_note_key ON matchup_note (COALESCE(my_champion_id, -1), vs_champion_id);

      -- D-024: finished games, with the rank right after the game when Pickwise saw it.
      CREATE TABLE my_game (
        game_id          INTEGER PRIMARY KEY,
        played_at        TEXT NOT NULL,
        queue_id         INTEGER NOT NULL,
        patch            TEXT NOT NULL,
        duration_s       INTEGER NOT NULL,
        champion_id      INTEGER NOT NULL,
        role             TEXT,
        win              INTEGER NOT NULL CHECK (win IN (0, 1)),
        lane_opponent_id INTEGER,
        rank_after_json  TEXT,
        detail_json      TEXT NOT NULL
      ) STRICT;
      CREATE INDEX my_game_by_date ON my_game (played_at DESC, game_id DESC);
      CREATE INDEX my_game_by_opponent ON my_game (lane_opponent_id, champion_id);
    `,
  },
  {
    version: 2,
    name: 'last seen rank',
    sql: `
      -- D-099: one row, my rank as last read from the client.
      CREATE TABLE last_rank (
        id        INTEGER PRIMARY KEY CHECK (id = 1),
        rank_json TEXT NOT NULL,
        seen_at   TEXT NOT NULL
      ) STRICT;
    `,
  },
  {
    version: 3,
    name: 'rank history',
    sql: `
      -- D-103: one row each time my rank changed; since_at is when it was first seen, seen_at the last time.
      CREATE TABLE rank_history (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        rank_json TEXT NOT NULL,
        since_at  TEXT NOT NULL,
        seen_at   TEXT NOT NULL
      ) STRICT;
      INSERT INTO rank_history (rank_json, since_at, seen_at) SELECT rank_json, seen_at, seen_at FROM last_rank;
      DROP TABLE last_rank;
    `,
  },
  {
    version: 4,
    name: 'rank of each queue',
    sql: `
      -- D-137: the history so far is Solo/Duo's. Flex games had been stored with the Solo/Duo rank after them,
      -- which nothing read: it is not their rank.
      ALTER TABLE rank_history ADD COLUMN queue TEXT NOT NULL DEFAULT 'solo' CHECK (queue IN ('solo', 'flex'));
      UPDATE my_game SET rank_after_json = NULL WHERE queue_id = 440;
    `,
  },
];

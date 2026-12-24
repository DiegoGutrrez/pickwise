import type { Clock, Logger } from '../../core/application/ports';
import type { Database } from './database';
import {
  SqliteChampionListsRepo,
  SqliteDatasetCacheRepo,
  SqliteGamesRepo,
  SqliteRankRepo,
  SqliteNotesRepo,
  SqliteSettingsRepo,
  SqliteSourceHealthRepo,
} from './repositories';

export { DATABASE_FILE_NAME, migrate, openDatabase, schemaVersion, type Database } from './database';
export { MIGRATIONS, type Migration } from './migrations';
export * from './repositories';

/** One of each repository over the same database; the composition root passes them to the services. */
export function createSqliteRepositories(
  db: Database,
  options: { clock: Clock; logger?: Logger },
): {
  settings: SqliteSettingsRepo;
  championLists: SqliteChampionListsRepo;
  notes: SqliteNotesRepo;
  games: SqliteGamesRepo;
  ranks: SqliteRankRepo;
  datasetCache: SqliteDatasetCacheRepo;
  sourceHealth: SqliteSourceHealthRepo;
} {
  const { clock, logger } = options;
  return {
    settings: new SqliteSettingsRepo(db, logger),
    championLists: new SqliteChampionListsRepo(db),
    notes: new SqliteNotesRepo(db),
    games: new SqliteGamesRepo(db, logger),
    ranks: new SqliteRankRepo(db, logger),
    datasetCache: new SqliteDatasetCacheRepo(db, clock, logger),
    sourceHealth: new SqliteSourceHealthRepo(db, logger),
  };
}

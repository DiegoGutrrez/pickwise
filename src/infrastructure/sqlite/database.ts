import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { MIGRATIONS, type Migration } from './migrations';

/** The file name inside the app's data folder (`%APPDATA%/Pickwise/`). */
export const DATABASE_FILE_NAME = 'pickwise.db';

export type Database = DatabaseSync;

/**
 * Opens (and creates when needed) the database at `path`, or an empty in-memory one for `':memory:'`,
 * and brings it to the newest schema. Throws when the file was written by a newer version of Pickwise.
 */
export function openDatabase(path: string, migrations: readonly Migration[] = MIGRATIONS): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    // WAL keeps readers and the single writer from blocking each other; it does not apply to memory.
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = NORMAL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    migrate(db, migrations);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

export function schemaVersion(db: Database): number {
  const row = db.prepare('PRAGMA user_version').get();
  return Number(row?.['user_version'] ?? 0);
}

/**
 * Runs the migrations above the database's version, each in its own transaction with the version bump.
 * Calling it on an up-to-date database changes nothing.
 */
export function migrate(db: Database, migrations: readonly Migration[] = MIGRATIONS): void {
  assertSequence(migrations);
  const latest = migrations.at(-1)?.version ?? 0;
  const current = schemaVersion(db);
  if (current > latest) {
    throw new Error(
      `The database is at schema version ${current} but this Pickwise only knows up to ${latest}: it was written by a newer version.`,
    );
  }
  for (const migration of migrations) {
    if (migration.version <= current) continue;
    transaction(db, () => {
      db.exec(migration.sql);
      // PRAGMA takes no bound parameters; the version is a number from our own list.
      db.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
}

function assertSequence(migrations: readonly Migration[]): void {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new Error(
        `Migrations must be numbered 1, 2, 3…: found ${migration.version} at position ${index + 1}.`,
      );
    }
  });
}

/** Runs `fn` in one transaction: all of its writes happen, or none do. Not reentrant. */
export function transaction<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

/** All the rows of a query, typed by the caller (the columns are the ones the caller selected). */
export function selectAll<Row>(db: Database, sql: string, ...params: SQLInputValue[]): Row[] {
  return db.prepare(sql).all(...params) as unknown as Row[];
}

/** The first row of a query, or null. */
export function selectOne<Row>(db: Database, sql: string, ...params: SQLInputValue[]): Row | null {
  return (db.prepare(sql).get(...params) as unknown as Row | undefined) ?? null;
}

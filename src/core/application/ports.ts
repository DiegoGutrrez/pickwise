/**
 * Every port (architecture.md section 6): the interfaces the application needs from the outside world,
 * named after what it needs, not after the technology. The application never sees an LCU path, a URL or
 * SQL.
 */
import type {
  AppUpdate,
  UpdateCheck,
  BuildVariant,
  ChampionAbilities,
  ChampionId,
  ChampionInfo,
  ChampionListEntry,
  ChampionStats,
  ChampSelectSnapshot,
  ClientStatus,
  Filters,
  GameDetail,
  GameId,
  GameSummary,
  HealthCheck,
  IsoDateTime,
  ItemInfo,
  ItemStats,
  Locale,
  MatchupNote,
  MatchupStats,
  Mastery,
  Me,
  Phase,
  QueryKind,
  Rank,
  RankedQueue,
  Ranks,
  RankSnapshot,
  Region,
  Role,
  RoleRates,
  RunePage,
  RunePageInfo,
  RuneTree,
  Settings,
  SettingsPatch,
  SourceDataset,
  SourceId,
  SpellId,
  SpellInfo,
  StoredGame,
  StoredGameSummary,
  LobbyInfo,
  MatchSearch,
  SynergyStats,
  Tier,
  Unsubscribe,
} from '../domain/types';
import type { LiveGame } from '../domain/live';
import type { AppState, IntentName, IntentResult, ValidIntentPayload } from '../../shared/contract';

// ─── League client (infrastructure/lcu) ──────────────────────────────────────────────────────────────

export interface LeagueClientPort {
  status(): ClientStatus;
  onStatus(listener: (status: ClientStatus) => void): Unsubscribe;
  /** The gameflow phase, mapped to `Phase`. */
  onPhase(listener: (phase: Phase) => void): Unsubscribe;
  /** Every champ select update, already mapped to domain types; null when champ select ends. */
  onChampSelect(listener: (snapshot: ChampSelectSnapshot | null) => void): Unsubscribe;
  onGameEnded(listener: (gameId: GameId) => void): Unsubscribe;
  /** My lobby; null when there is none or it cannot be read. */
  onLobby(listener: (lobby: LobbyInfo | null) => void): Unsubscribe;
  /** The matchmaking search; null when I am not in queue or it cannot be read. */
  onMatchSearch(listener: (search: MatchSearch | null) => void): Unsubscribe;
}

export interface PlayerProfilePort {
  getMe(): Promise<Me>;
  /** My rank in each ranked queue, read together. */
  getRanks(): Promise<Ranks>;
  getMastery(): Promise<Mastery[]>;
}

export interface MatchHistoryPort {
  /** The client's recent games, newest first (it keeps only the last 20). */
  listRecent(): Promise<GameSummary[]>;
  getGame(id: GameId): Promise<GameDetail>;
}

export interface RunePagesPort {
  list(): Promise<RunePageInfo[]>;
  capacity(): Promise<{ canAdd: boolean }>;
  /** Replaces the page with this ID, or creates a new one when `id` is null (D-027). */
  replace(id: number | null, page: RunePage): Promise<void>;
}

export interface SummonerSpellsPort {
  /** `spell1` goes on D, `spell2` on F. */
  set(spell1: SpellId, spell2: SpellId): Promise<void>;
  current(): Promise<[SpellId, SpellId]>;
}

// ─── Aggregated statistics (one implementation per source) ───────────────────────────────────────────

export interface TierListQuery {
  role: Role;
  filters: Filters;
}

/** The subject's matchups against opponents in `opponentRole` (by default its own lane). */
export interface MatchupQuery {
  championId: ChampionId;
  role: Role;
  opponentRole?: Role;
  filters: Filters;
}

/** The subject's synergies with allies in `allyRole` (support with BOTTOM, or an ADC with UTILITY). */
export interface SynergyQuery {
  championId: ChampionId;
  role: Role;
  allyRole: Role;
  filters: Filters;
}

export interface RoleRatesQuery {
  filters: Filters;
}

export interface BuildQuery {
  championId: ChampionId;
  role: Role;
  filters: Filters;
}

export interface ItemStatsQuery {
  championId: ChampionId;
  role: Role;
  filters: Filters;
}

/**
 * What a source can answer for one kind of query (M5). A requested filter in `tiers` / `regions` is
 * applied as asked; any other is answered with `fixedTier` / `fixedRegion` when the source has one (and
 * the dataset's `effective` says so), or rejected before any request.
 */
export interface QueryCapability {
  tiers: Tier[];
  regions: Region[];
  fixedTier?: Tier;
  fixedRegion?: Region;
  /** `any`: the source takes a patch parameter; `current`: it only serves the current patch. */
  patches: 'current' | 'any';
  /** Matchups only: the opponent may play another role. Without it, only lane opponents. */
  otherLanes?: boolean;
}

export interface SourceCapabilities {
  queries: Partial<Record<QueryKind, QueryCapability>>;
}

/**
 * One aggregated statistics source. Every method validates the response and throws a `SourceFailure`
 * (see below) on any problem: format, unavailable or blocked.
 */
export interface StatsSourcePort {
  readonly id: SourceId;
  readonly capabilities: SourceCapabilities;
  getTierList(q: TierListQuery): Promise<SourceDataset<ChampionStats>>;
  getMatchups(q: MatchupQuery): Promise<SourceDataset<MatchupStats>>;
  getSynergies(q: SynergyQuery): Promise<SourceDataset<SynergyStats>>;
  getRoleRates?(q: RoleRatesQuery): Promise<SourceDataset<RoleRates>>;
  getBuildVariants?(q: BuildQuery): Promise<SourceDataset<BuildVariant>>;
  getItemStats?(q: ItemStatsQuery): Promise<SourceDataset<ItemStats>>;
}

export type SourceFailureKind = 'format' | 'unavailable' | 'blocked';

/**
 * What every source error carries (M5, D-022). The error classes live in
 * `infrastructure/sources/common`; the application only reads these fields, through `isSourceFailure`.
 */
export interface SourceFailure extends Error {
  readonly sourceFailure: SourceFailureKind;
  readonly source: SourceId;
  /** The response's structural fingerprint, for `format` failures. */
  readonly fingerprint?: string;
  /** The HTTP status, when there was one. */
  readonly status?: number;
}

export function isSourceFailure(error: unknown): error is SourceFailure {
  return (
    error instanceof Error &&
    'sourceFailure' in error &&
    (error.sourceFailure === 'format' ||
      error.sourceFailure === 'unavailable' ||
      error.sourceFailure === 'blocked')
  );
}

// ─── Static game data (infrastructure/static) ────────────────────────────────────────────────────────

export interface StaticDataPort {
  /** "16.24"-style. */
  currentPatch(): Promise<string>;
  champions(locale: Locale): Promise<ChampionInfo[]>;
  abilities(championId: ChampionId, locale: Locale): Promise<ChampionAbilities>;
  items(locale: Locale): Promise<ItemInfo[]>;
  runes(locale: Locale): Promise<RuneTree[]>;
  spells(locale: Locale): Promise<SpellInfo[]>;
}

// ─── Persistence (infrastructure/sqlite) ─────────────────────────────────────────────────────────────

export interface SettingsRepo {
  /** The stored settings, or the defaults when nothing is stored yet. */
  get(): Promise<Settings>;
  /** Merges each section one level deep (`applySettingsPatch`) and returns the result. */
  update(patch: SettingsPatch): Promise<Settings>;
}

export interface ChampionListsRepo {
  all(): Promise<ChampionListEntry[]>;
  /** A champion is in at most one list; `list: null` takes it out. */
  set(entry: ChampionListEntry | { championId: ChampionId; list: null }): Promise<void>;
}

export interface NoteKey {
  myChampionId: ChampionId | null;
  vsChampionId: ChampionId;
}

export interface NotesRepo {
  all(): Promise<MatchupNote[]>;
  /** Creates or replaces the note with the same key. */
  set(note: MatchupNote): Promise<void>;
  remove(key: NoteKey): Promise<void>;
}

/** My rank as last read from the client, and when. */
export interface SeenRank {
  rank: Rank;
  seenAt: IsoDateTime;
}

/** Keeps how my rank in each queue changed over time, and when it was last seen (D-099, D-103, D-137). */
export interface RankRepo {
  latest(queue: RankedQueue): Promise<SeenRank | null>;
  /** Adds a point only when tier, division or LP differ from the latest one. */
  record(queue: RankedQueue, seen: SeenRank): Promise<void>;
  /** Oldest first. */
  history(queue: RankedQueue): Promise<RankSnapshot[]>;
}

export interface GamesRepo {
  /** Idempotent: storing the same game twice keeps one. */
  upsert(game: StoredGame): Promise<void>;
  has(id: GameId): Promise<boolean>;
  /** Newest first. */
  recent(limit: number): Promise<StoredGame[]>;
  /** Every stored game without its detail, newest first. */
  summaries(): Promise<StoredGameSummary[]>;
  /** Me in `role` against that champion; only the games that count (`countsForRecord`, D-085). */
  matchupRecord(q: {
    role: Role;
    myChampionId?: ChampionId;
    vsChampionId: ChampionId;
  }): Promise<{ wins: number; losses: number }>;
}

/** Identifies one cached source answer (M6: `source:kind:subject:role:filters`). */
export interface CacheKey {
  source: SourceId;
  kind: QueryKind;
  /** The queried champion; null for tier lists and role rates. */
  subject: ChampionId | null;
  role: Role | null;
  /** The other role of the query (opponent or ally), when it has one. */
  otherRole: Role | null;
  filters: Filters;
}

/** A stable text form of a cache key, for storage. */
export function cacheKeyToString(key: CacheKey): string {
  const { tier, region, patch } = key.filters;
  return [
    key.source,
    key.kind,
    key.subject ?? '-',
    key.role ?? '-',
    key.otherRole ?? '-',
    tier,
    region,
    patch ?? 'current',
  ].join(':');
}

export interface CachedDataset<T> {
  dataset: SourceDataset<T>;
  storedAt: IsoDateTime;
}

export interface DatasetCacheRepo {
  get<T>(key: CacheKey): Promise<CachedDataset<T> | null>;
  /** Replaces whatever was stored under the same key. */
  put<T>(key: CacheKey, dataset: SourceDataset<T>): Promise<void>;
  /** Deletes what was stored before that time (D-066: older than 30 days, on start). */
  prune(before: IsoDateTime): Promise<void>;
}

export interface SourceHealthRepo {
  record(check: HealthCheck): Promise<void>;
  /** The newest record of each source and kind. */
  latest(): Promise<HealthCheck[]>;
  /** Every record of a source, oldest first. */
  history(source: SourceId): Promise<HealthCheck[]>;
  /** Deletes the records before that time, except the newest of each source and kind (its current state). */
  prune(before: IsoDateTime): Promise<void>;
}

// ─── Cross-cutting ───────────────────────────────────────────────────────────────────────────────────

export interface Clock {
  now(): Date;
}

export type LogData = Record<string, unknown> | unknown[] | string | number | boolean | null;

/** Scoped logging (`lcu`, `sources:blitz`…). Never pass Riot IDs or PUUIDs (architecture section 10). */
export interface Logger {
  debug(scope: string, message: string, data?: LogData): void;
  info(scope: string, message: string, data?: LogData): void;
  warn(scope: string, message: string, data?: LogData): void;
  error(scope: string, message: string, data?: LogData): void;
}

/** Sends the whole `AppState` to the renderer. */
export interface StatePublisher {
  publish(state: AppState): void;
}

/**
 * Receives every intent after the IPC bridge has validated it (implemented by the app service, WP-10).
 */
export interface IntentHandler {
  handle<K extends IntentName>(name: K, payload: ValidIntentPayload<K>): Promise<IntentResult<K>>;
}

// ─── New versions of Pickwise (infrastructure/electron) ──────────────────────────────────────────────

export interface AppUpdaterPort {
  /** The newer version found, or null. */
  current(): AppUpdate | null;
  /** How the last look for one went. */
  lastCheck(): UpdateCheck | null;
  /** Looks for one now; a failure is told by `lastCheck`, not a rejection. */
  check(): Promise<void>;
  onChange(listener: () => void): Unsubscribe;
  /** Downloads it; a failure is the step `failed`, not a rejection. */
  download(): Promise<void>;
  /** Closes Pickwise, installs the downloaded version and opens it. */
  restart(): void;
}

// ─── Live game ───────────────────────────────────────────────────────────────────────────────────────

/** The Live Client Data API (M3): read only, on this machine. */
export interface LiveGamePort {
  /**
   * Polls until unsubscribed, telling every reading; null while the game does not answer (loading screen,
   * or the game is gone).
   */
  watch(listener: (game: LiveGame | null) => void): Unsubscribe;
}

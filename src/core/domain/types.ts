/**
 * Domain types (architecture.md section 7). Pure data: no imports, no I/O.
 *
 * Every game entity is a numeric ID (D-032): names are resolved only in the renderer, in the user's language.
 * Win rates are never stored here as percentages from a source: sources give raw counts (games and wins)
 * and the merge functions (section 9) derive the shown numbers.
 */

// ─── Identifiers ─────────────────────────────────────────────────────────────────────────────────────

export type ChampionId = number;
export type ItemId = number;
/** A rune (perk) ID, including the stat shards. */
export type RuneId = number;
/** A rune path (style) ID: Precision 8000, Domination 8100, Sorcery 8200, Resolve 8400, Inspiration 8300. */
export type RuneStyleId = number;
export type SpellId = number;
/** The League client's numeric game ID. */
export type GameId = number;
/** An ISO 8601 timestamp, as text so it survives IPC and JSON storage unchanged. */
export type IsoDateTime = string;
export type Unsubscribe = () => void;

// ─── Enumerations ────────────────────────────────────────────────────────────────────────────────────

export const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const;
/** Lane order, as League shows it. UTILITY is support. */
export type Role = (typeof ROLES)[number];

export const SOURCE_IDS = ['blitz', 'lolalytics', 'opgg'] as const;
/** The aggregated statistics sources (D-020, D-029). u.gg and dpm.lol are ruled out (D-007, D-020). */
export type SourceId = (typeof SOURCE_IDS)[number];

export const TIERS = [
  'ALL',
  'BRONZE',
  'SILVER',
  'GOLD',
  'PLATINUM_PLUS',
  'EMERALD_PLUS',
  'DIAMOND_PLUS',
  'MASTER_PLUS',
] as const;
/**
 * Rank filter of the statistics, lowest first. Bronze, Silver and Gold are that rank alone: not every source
 * has them "and above" (D-120). `ALL` is "All ranks" in the filter menu; `PLATINUM_PLUS` exists so that
 * sources can report honest effective filters (Blitz builds are Platinum+ only).
 */
export type Tier = (typeof TIERS)[number];

export const REGIONS = ['WORLD', 'EUW', 'EUNE', 'NA', 'KR'] as const;
/** Region filter. `WORLD` is "Global", the default (D-041). */
export type Region = (typeof REGIONS)[number];

export const PHASES = [
  'idle',
  'lobby',
  'matchmaking',
  'readyCheck',
  'champSelect',
  'inGame',
  'postGame',
] as const;
/** The League client's gameflow, mapped to what Pickwise cares about. */
export type Phase = (typeof PHASES)[number];

export const UPDATE_STEPS = ['available', 'downloading', 'ready', 'failed'] as const;
/** A newer version of Pickwise (D-136): offered, on its way, waiting for the restart, or not downloaded. */
export interface AppUpdate {
  version: string;
  step: (typeof UPDATE_STEPS)[number];
  /** Of the download, 0 to 100. */
  percent: number;
}
/** The last look for a newer version; null before the first one. */
export const UPDATE_CHECKS = ['checking', 'done', 'failed'] as const;
export type UpdateCheck = (typeof UPDATE_CHECKS)[number];

export const CLIENT_STATUSES = ['disconnected', 'connecting', 'connected'] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

/** The kinds of query a statistics source can answer. Also part of the cache key. */
export const QUERY_KINDS = ['tierList', 'matchups', 'synergies', 'roleRates', 'builds', 'itemStats'] as const;
export type QueryKind = (typeof QUERY_KINDS)[number];

// ─── Filters and counts ──────────────────────────────────────────────────────────────────────────────

/** `patch` is "16.24"-style; null means "the current patch". */
export interface Filters {
  tier: Tier;
  region: Region;
  patch: string | null;
}

/** Raw counts from the subject's point of view. */
export interface Counts {
  games: number;
  wins: number;
}

// ─── Source statistics ───────────────────────────────────────────────────────────────────────────────

export interface ChampionStats extends Counts {
  championId: ChampionId;
  role: Role;
  /** Share of games in this role in which the champion is picked, 0 to 1. */
  pickRate?: number;
  /** Share of games in which the champion is banned, 0 to 1. */
  banRate?: number;
}

/** The subject (`championId`) against `opponentId`. */
export interface MatchupStats extends Counts {
  championId: ChampionId;
  role: Role;
  opponentId: ChampionId;
  opponentRole: Role;
}

/** The subject (`championId`) with `allyId` on its team. */
export interface SynergyStats extends Counts {
  championId: ChampionId;
  role: Role;
  allyId: ChampionId;
  allyRole: Role;
}

/** How often a champion plays each role; shares add up to 1 (D-025). */
export interface RoleRates {
  championId: ChampionId;
  rates: Record<Role, number>;
}

/** One source's answer to one query, already mapped to domain types. */
export interface SourceDataset<T> {
  source: SourceId;
  requested: Filters;
  /** What the source really applied (lolalytics counters: region WORLD; OP.GG: Emerald+; Blitz builds: Platinum+). */
  effective: Filters;
  fetchedAt: IsoDateTime;
  /**
   * The game's patch when it was fetched, saved with the cached answer by the data service: what an answer
   * that does not say its patch is from. Adapters leave it out.
   */
  currentPatch?: string;
  /** The source's win rate bias c_s, in points (section 9). lolalytics ≈ 2.2, the others 0. */
  calibration: number;
  /** The queried champion's own base stats in its role, when the source gives them. */
  subject?: ChampionStats;
  rows: T[];
  /** Base stats of each opponent or ally in its role, when the source gives them. */
  baseOf: Record<ChampionId, Counts>;
}

// ─── Builds (D-013, D-030, D-052, D-055) ─────────────────────────────────────────────────────────────

export type Ability = 'Q' | 'W' | 'E' | 'R';

/** A rune page as the client stores it: two paths, 4 + 2 runes and 3 shards in `runeIds`, in client order. */
export interface RuneSelection {
  primaryStyleId: RuneStyleId;
  subStyleId: RuneStyleId;
  runeIds: RuneId[];
}

/** How often a variant takes one rune, for the rune editor (D-052). */
export interface RuneOptionStats extends Counts {
  runeId: RuneId;
  /**
   * The position in `RuneSelection.runeIds` this option competes for: 0 the keystone, 1–3 the rows of the
   * primary path, 4–5 the two secondary picks, 6–8 the three shards. The same rune can appear in two slots
   * (a shard in two rows, a secondary rune as first or second pick). Absent when the source does not say.
   */
  slot?: number;
  /** Share of the variant's games that take this rune, 0 to 1. */
  pickRate: number;
}

export interface SpellPairStats extends Counts {
  spells: [SpellId, SpellId];
  pickRate: number;
}

export interface SkillOrderStats extends Counts {
  /** The order abilities are maxed in, for example ['W', 'E', 'Q']. */
  maxOrder: Ability[];
  /** The point spent at each level, 1 to 18 (may be shorter when the source gives fewer levels). */
  sequence: Ability[];
  pickRate?: number;
}

export interface ItemSetStats extends Counts {
  items: ItemId[];
  pickRate?: number;
}

export interface ItemOptionStats extends Counts {
  itemId: ItemId;
  pickRate?: number;
}

/** A slot after the core: the options for the 4th, 5th or 6th item, and a bot laner's 7th (D-148). */
export interface ItemSlotStats {
  slot: 4 | 5 | 6 | 7;
  options: ItemOptionStats[];
}

/** An item the build's players also buy, at any point of the game. */
export interface SituationalItemStats extends Counts {
  itemId: ItemId;
  /** Its average place in the order of purchase, 0 for the first item. */
  averageIndex: number;
}

/** Win rate split by game length (D-055); only when a source gives it. */
export interface GameLengthStats {
  under25: Counts;
  from25to35: Counts;
  over35: Counts;
}

/** A build variant by playstyle (D-030: never by matchup), with its rune page, spells, items and skills. */
export interface BuildVariant extends Counts {
  /** Stable for the same champion, role and source (for example Blitz's tag); used by the user's edits. */
  key: string;
  source: SourceId;
  championId: ChampionId;
  role: Role;
  /** The source's own name for the variant, when it has one (open question of D-055). */
  name: string | null;
  /** Share of the champion's games that play this variant, 0 to 1. */
  pickRate?: number;
  /** The variant's most common page. */
  runes: RuneSelection;
  /** Every rune the variant takes, with its pick rate, for the rune editor. */
  runeOptions: RuneOptionStats[];
  spells: SpellPairStats[];
  skillOrders: SkillOrderStats[];
  startingItems: ItemSetStats[];
  /** The core path in buy order, usually boots and two items. */
  core: ItemSetStats[];
  slots: ItemSlotStats[];
  /** Every other item bought with the build; absent when the source has no such list (D-138). */
  situational?: SituationalItemStats[];
  byGameLength: GameLengthStats | null;
}

/** 1 to 3 marks on one axis of the build focus (D-055). */
export type FocusMarks = 1 | 2 | 3;

/** What a build can be good at (D-090), for every role. */
export type FocusAxis =
  | 'physicalDamage'
  | 'magicDamage'
  | 'attackSpeed'
  | 'crit'
  | 'penetration'
  | 'durability'
  | 'healShield'
  | 'lifeSteal'
  | 'abilityHaste';

/** What a build is good at (D-055, D-090), by `buildFocus`: only the axes with marks, strongest first. */
export type BuildFocus = { axis: FocusAxis; marks: FocusMarks }[];

/** An item's win rate impact for a champion (WRI: win rate after buying minus before). */
export interface ItemStats extends Counts {
  itemId: ItemId;
  championId: ChampionId;
  role: Role;
  pickRate?: number;
  /** In points; null when the source does not give it. */
  winRateImpact: number | null;
}

// ─── Merged and ranked statistics (section 9) ────────────────────────────────────────────────────────

/** Result of merging sources. Depends only on the data, never on the user's lists. Cacheable. */
export interface MergedStat {
  /** The candidate. */
  championId: ChampionId;
  /** The shown win rate, in percent. */
  wr: number;
  baseWr: number;
  /** Matchup or synergy advantage, in points. */
  delta: number;
  /** Largest sample among the sources (D-009). */
  games: number;
  /**
   * How common the pair is, 0 to 1 (D-088): the row's games out of all the games of the queried champion in
   * its role; in a tier list, the champion's games out of all the games of the role. Null when no source
   * gives the total.
   */
  share: number | null;
  pickRate?: number;
  perSource: { source: SourceId; games: number; wr: number; delta: number }[];
}

export const BADGES = ['hot', 'counter', 'favorite', 'penalized', 'lowSample'] as const;
/** hot · real counter · favorite · penalized · low sample (D-010, D-012, D-020, D-028, D-039). */
export type Badge = (typeof BADGES)[number];

export type Reliability = 'low' | 'medium' | 'high';

/** A merged stat after applying the user's settings and lists. */
export interface RankedEntry {
  stat: MergedStat;
  reliability: Reliability;
  badges: Badge[];
  sortScore: number;
}

/** What the champ select panel needs, before any layout decision. */
export interface PanelData {
  /** The enemy in my role. */
  enemyLaner: { championId: ChampionId; guessed: boolean } | null;
  myDuo: ChampionId | null;
  counters: RankedEntry[] | null;
  duos: RankedEntry[] | null;
  overlap: { championId: ChampionId; counter: RankedEntry; duo: RankedEntry; score: number }[] | null;
  blind: RankedEntry[] | null;
  dataAge: { oldest: IsoDateTime | null; sources: SourceId[]; stale: boolean };
}

export const COUNTER_SORTS = ['winRate', 'realCounter'] as const;
/** Sort of the counters list (D-010, D-019). */
export type CounterSort = (typeof COUNTER_SORTS)[number];

export const BLIND_SORTS = ['winRate', 'pickRate', 'personal'] as const;
/** Sort of the blind list (section 9). */
export type BlindSort = (typeof BLIND_SORTS)[number];

// ─── Champ select (from the League client, already mapped) ───────────────────────────────────────────

export type ChampSelectTimerPhase = 'PLANNING' | 'BAN_PICK' | 'FINALIZATION' | 'GAME_STARTING' | 'UNKNOWN';

/**
 * One player slot. No names, Riot IDs or PUUIDs: ranked champ select hides the other players and Pickwise
 * never tries to identify them (D-050).
 */
export interface ChampSelectCell {
  cellId: number;
  /** The locked (or currently selected) champion; null when none. */
  championId: ChampionId | null;
  /** The champion the player is hovering before locking (D-024); null when none. */
  hoverChampionId: ChampionId | null;
  /** The position the client assigned, when it gives one (my team only, usually). */
  assignedRole: Role | null;
  spells: [SpellId, SpellId] | null;
}

export interface ChampSelectAction {
  id: number;
  actorCellId: number;
  type: 'pick' | 'ban' | 'other';
  championId: ChampionId | null;
  completed: boolean;
  inProgress: boolean;
}

/** A champ select session as the League client adapter maps it (M1). */
export interface ChampSelectSnapshot {
  localCellId: number;
  myTeam: ChampSelectCell[];
  theirTeam: ChampSelectCell[];
  bans: { myTeam: ChampionId[]; theirTeam: ChampionId[] };
  actions: ChampSelectAction[];
  timer: { phase: ChampSelectTimerPhase; remainingMs: number };
  /** When the adapter received it. */
  receivedAt: IsoDateTime;
}

/** One enemy slot in the reduced state: what is locked and what is only hovered. */
export interface EnemyCell {
  cellId: number;
  locked: ChampionId | null;
  hovered: ChampionId | null;
}

/** Output of `reduceChampSelect` (M9, WP-07). */
export interface ChampSelectState {
  /**
   * Grows whenever the reduced state changes (a snapshot that only moves the timer keeps it); data results
   * for an older revision never reach the panel (section 5).
   */
  revision: number;
  myCellId: number;
  myTeam: ChampSelectCell[];
  enemies: EnemyCell[];
  /** This champ select has a ban phase; some queues do not. */
  hasBans: boolean;
  /** Mine show one by one; the client gives the enemies' all at once, when the ban phase ends. */
  bans: { myTeam: ChampionId[]; theirTeam: ChampionId[] };
  timerPhase: ChampSelectTimerPhase;
}

// ─── Personal data (from the League client) ──────────────────────────────────────────────────────────

/** The user's own account. Never logged (architecture section 10). */
export interface Me {
  puuid: string;
  gameName: string;
  tagLine: string;
  summonerLevel: number;
  profileIconId: number;
}

export type RankedTier =
  | 'UNRANKED'
  | 'IRON'
  | 'BRONZE'
  | 'SILVER'
  | 'GOLD'
  | 'PLATINUM'
  | 'EMERALD'
  | 'DIAMOND'
  | 'MASTER'
  | 'GRANDMASTER'
  | 'CHALLENGER';
export type Division = 'I' | 'II' | 'III' | 'IV';

/** The queues with a rank of their own. */
export type RankedQueue = 'solo' | 'flex';

/** My standing in a ranked queue. `division` is null for unranked and Master+. */
export interface Rank {
  tier: RankedTier;
  division: Division | null;
  lp: number;
  wins: number;
  losses: number;
}

export type Ranks = Record<RankedQueue, Rank>;

/** My rank as it was from a moment on, as read from the client. */
export interface RankSnapshot {
  rank: Rank;
  at: IsoDateTime;
}

export interface Mastery {
  championId: ChampionId;
  level: number;
  points: number;
  lastPlayedAt: IsoDateTime | null;
}

/** A row of the client's recent match history (the last 20 games). */
export interface GameSummary {
  gameId: GameId;
  playedAt: IsoDateTime;
  queueId: number;
  durationS: number;
  championId: ChampionId;
  role: Role | null;
  win: boolean;
}

/** One player in a finished game. No names: only champions, items and numbers. */
export interface GameParticipant {
  participantId: number;
  teamId: 100 | 200;
  championId: ChampionId;
  /** The client's role, which is unreliable (M8); null when missing. */
  role: Role | null;
  win: boolean;
  spells: [SpellId, SpellId];
  runes: RuneSelection | null;
  /** Final items, slots 0 to 6 (6 is the trinket); 0 means empty. */
  items: ItemId[];
  kills: number;
  deaths: number;
  assists: number;
  visionScore: number;
  wardsPlaced: number;
  wardsKilled: number;
  controlWardsBought: number;
  creepScore: number;
  goldEarned: number;
  damageToChampions: number;
  /** Missing in games stored before Pickwise kept it. */
  turretDamage?: number;
}

/** The big monsters one team took. */
export interface TeamObjectives {
  teamId: 100 | 200;
  dragons: number;
  heralds: number;
  voidgrubs: number;
}

export interface GameDetail {
  gameId: GameId;
  playedAt: IsoDateTime;
  queueId: number;
  /** "16.24"-style. */
  patch: string;
  durationS: number;
  /** The participant who is me. */
  myParticipantId: number;
  participants: GameParticipant[];
  /** Missing in games stored before Pickwise kept it. */
  teams?: TeamObjectives[];
}

/** A finished game in the local store (D-024, M7 `my_game`). */
export interface StoredGame {
  gameId: GameId;
  playedAt: IsoDateTime;
  queueId: number;
  patch: string;
  durationS: number;
  championId: ChampionId;
  role: Role | null;
  win: boolean;
  laneOpponentId: ChampionId | null;
  /**
   * My rank right after the game, in the game's own ranked queue, when Pickwise saw it: the LCU history has
   * no LP per game, so the idle view's LP charts are built from these (ui-window.md, idle).
   */
  rankAfter: Rank | null;
  detail: GameDetail;
}

/** A stored game without its detail, cheap enough to read all of them for totals. */
export type StoredGameSummary = Omit<StoredGame, 'detail'>;

// ─── The client outside champ select (idle view) ─────────────────────────────────────────────────────

/** My lobby: the queue and *my* two positions. Nothing about the other players is ever mapped (D-050). */
export interface LobbyInfo {
  queueId: number | null;
  positions: (Role | 'FILL')[];
}

/** The matchmaking search while in queue. */
export interface MatchSearch {
  timeInQueueS: number;
  estimatedS: number | null;
}

// ─── Rune pages in the client (D-027) ────────────────────────────────────────────────────────────────

export interface RunePage extends RuneSelection {
  name: string;
}

export interface RunePageInfo extends RunePage {
  id: number;
  isEditable: boolean;
  isActive: boolean;
}

// ─── Static game data (Data Dragon, D-024, D-032) ────────────────────────────────────────────────────

/** A Data Dragon locale, such as "en_US". */
export type Locale = string;

export interface ChampionInfo {
  id: ChampionId;
  /** Data Dragon's key, for example "Nautilus". */
  key: string;
  name: string;
  title: string;
  tags: string[];
}

export interface ChampionAbility {
  slot: Ability | 'P';
  name: string;
  description: string;
}

export interface ChampionAbilities {
  championId: ChampionId;
  abilities: ChampionAbility[];
}

export interface ItemInfo {
  id: ItemId;
  name: string;
  description: string;
  gold: { base: number; total: number; sell: number; purchasable: boolean };
  /** Data Dragon stats, for example { FlatHPPoolMod: 200 }; the build focus (D-055) reads them. */
  stats: Record<string, number>;
  tags: string[];
  from: ItemId[];
  into: ItemId[];
}

export interface RuneInfo {
  id: RuneId;
  key: string;
  name: string;
  shortDesc: string;
}

/** A full rune path, for the rune editor (D-052). Stat shards are a tree of their own (`isShards`). */
export interface RuneTree {
  id: RuneStyleId;
  key: string;
  name: string;
  isShards: boolean;
  /** Rows top to bottom: the keystones first. */
  slots: RuneInfo[][];
}

export interface SpellInfo {
  id: SpellId;
  key: string;
  name: string;
  description: string;
  cooldownS: number;
  /** Game modes it is available in, such as "CLASSIC". */
  modes: string[];
}

// ─── Settings and personal lists ─────────────────────────────────────────────────────────────────────

export const INTERFACE_SIZES = [90, 100, 110, 125, 150] as const;
/** The interface size in percent (D-056); Electron's zoom factor is this divided by 100. */
export type InterfaceSize = (typeof INTERFACE_SIZES)[number];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the window was last (architecture M12). Null until the first close. */
export interface WindowPlacement {
  displayId: number;
  bounds: Rect;
  maximized: boolean;
}

/** The role my duo plays, for the roles that can choose it (D-117). */
export interface DuoChoices {
  TOP: 'JUNGLE' | 'MIDDLE';
  JUNGLE: 'TOP' | 'MIDDLE';
  MIDDLE: 'TOP' | 'JUNGLE';
}

export interface Settings {
  duos: DuoChoices;
  filters: {
    /** `fromRank` follows my rank (D-003); otherwise a fixed tier. */
    tier: 'fromRank' | Tier;
    region: Region;
    /** null follows the current patch; an older one is used while the app still offers it. */
    patch: string | null;
  };
  /** What the app remembers to tell what is new at the next start (D-096). Not a setting the user edits. */
  seen: {
    /** The newest current patch seen; null on the first run. */
    patch: string | null;
  };
  sources: {
    /** Combine the enabled sources (D-029, D-031); off: the first valid one wins. */
    combine: boolean;
    /** Priority order (D-020, D-031). Always lists every source once. */
    order: SourceId[];
    enabled: Record<SourceId, boolean>;
  };
  thresholds: {
    /** 🔥 hot when the base WR is at least this (D-028). */
    hotBaseWr: number;
    /** 🎯 real counter when the matchup delta is at least this, in points (D-028). */
    counterDelta: number;
    /** Rows under this share of the games are left out, in percent (`MergedStat.share`, D-088). Any role. */
    minSharePct: number;
  };
  display: {
    badgeStyle: 'words' | 'icons';
    /** 3 to 25 (D-040). */
    rowsPerList: number;
    counterSort: CounterSort;
    showHidden: boolean;
  };
  personal: {
    /** The *Comfort picks* switch (ui-window.md, settings). */
    comfortPicks: boolean;
  };
  /** Experimental features, off by default (D-016). */
  experimental: {
    twoVsTwo: boolean;
    importOnLockIn: boolean;
  };
  build: {
    /** Which key Flash goes on when importing spells (D-052). */
    flashKey: 'D' | 'F';
  };
  sounds: {
    /** A voice says each objective's name one minute before it appears (D-157). */
    objectives: boolean;
    /** From 0 to 100, on top of the Windows mixer's. */
    volume: number;
  };
  window: {
    interfaceSize: InterfaceSize;
    placement: WindowPlacement | null;
  };
  /** English only for now (D-032). */
  language: 'en';
  client: {
    /** Overrides the default lockfile location (M1); null for the default. */
    lockfilePath: string | null;
  };
}

/** A settings change: each section is merged one level deep; arrays and records are replaced. */
export type SettingsPatch = {
  [K in keyof Settings]?: Settings[K] extends object ? Partial<Settings[K]> : Settings[K];
};

export type ChampionList = 'hidden' | 'penalized' | 'favorite';

/** A champion in one of the personal lists (D-012). Favorite and penalized are only labels (D-086). */
export interface ChampionListEntry {
  championId: ChampionId;
  list: ChampionList;
}

/** A note for a matchup; `myChampionId` null means "any of my champions" (D-037). */
export interface MatchupNote {
  myChampionId: ChampionId | null;
  vsChampionId: ChampionId;
  text: string;
  updatedAt: IsoDateTime;
}

/** The user's edits to a variant's rune page, for the current champ select only: never stored (D-089). */
export interface RuneEdit {
  championId: ChampionId;
  variantKey: string;
  runes: RuneSelection;
}

// ─── Source health (D-022) ───────────────────────────────────────────────────────────────────────────

export type HealthCheckName =
  'format' | 'consistency' | 'agreement' | 'freshness' | 'blocked' | 'unavailable';
export type HealthStatus = 'ok' | 'warning' | 'broken' | 'blocked';

/** One problem found by a check. `code` is stable and translated in the UI, never shown raw. */
export interface HealthProblem {
  check: HealthCheckName;
  code: string;
  data?: Record<string, string | number | boolean | null>;
}

/** One health record per check run (M6, M7 `source_health`). */
export interface HealthCheck {
  source: SourceId;
  kind: QueryKind;
  checkedAt: IsoDateTime;
  status: HealthStatus;
  /** The structural fingerprint of the response (D-022); null when there was no response. */
  fingerprint: string | null;
  problems: HealthProblem[];
  /** Pearson correlation against the main source; null when not computed. */
  correlation: number | null;
  /** Games in the response, for the idle data column. */
  games: number | null;
}

/**
 * The game being played (in-game-design.md): the last live reading, the builds and item figures of my
 * champion, and what I picked on screen. All of it is forgotten when the game ends.
 */
import { gameNeeds, type Need } from '../../domain/advice';
import { rememberedBuilds } from '../../domain/build-rates';
import { recommendedVariant } from '../../domain/builds';
import { gameValue, type GameValue } from '../../domain/game-value';
import { teamGoldDifference, myPlayer } from '../../domain/in-game';
import { withHiddenBoots, type SeenBoots } from '../../domain/hidden-boots';
import type { LiveGame } from '../../domain/live';
import { situational, type Situational } from '../../domain/situational';
import { readGame, type GameState } from '../../domain/threat';
import type {
  BuildVariant,
  ChampionId,
  ChampionInfo,
  Filters,
  ItemId,
  ItemInfo,
  ItemStats,
  MergedStat,
  Role,
  Unsubscribe,
} from '../../domain/types';
import { DataSlot } from '../champ-select/data-slot';
import type { DataService } from '../data/data-service';
import type { LiveGamePort } from '../ports';

/** A point of the gold chart is kept at most this often, in game seconds. */
export const HISTORY_EVERY_S = 10;

const NO_STATS: ItemStats[] = [];

export interface InGameSessionDeps {
  live: LiveGamePort;
  data: Pick<DataService, 'getBuildVariants' | 'getItemStats' | 'getTierList'>;
  champions: () => ReadonlyMap<ChampionId, ChampionInfo>;
  items: () => ReadonlyMap<ItemId, ItemInfo>;
  filters: () => Filters;
  onChange: () => void;
}

export class InGameSession {
  private stop: Unsubscribe | null = null;
  private reading: LiveGame | null = null;
  private stalled = false;
  /** The boots each bot laner was last seen with (D-148). */
  private readonly boots: SeenBoots = new Map();
  /** What champ select left: my champion and the variant I was looking at. */
  private picked: { championId: ChampionId; role: Role; variantKey: string | null } | null = null;
  private variantKey: string | null = null;
  private skills = 0;
  private pinned: ItemId | null = null;
  private asks: Need[] = [];
  /** How the players are in the last reading, and what each item is worth against them (D-145). */
  private gameState: GameState | null = null;
  private value: GameValue | null = null;
  /** The answer for each build, and what it recommended in the reading before. */
  private answers = new Map<string, { build: BuildVariant; stats: ItemStats[]; asked: Situational }>();
  private held = new Map<string, ReadonlySet<ItemId>>();
  private samples: { timeS: number; difference: number }[] = [];
  private readonly buildSlot: DataSlot<BuildVariant>;
  private readonly itemSlot: DataSlot<ItemStats>;
  /** My role's tier list, for what my champion really wins (D-150). */
  private readonly tierSlot: DataSlot<MergedStat>;
  private readonly realistic = rememberedBuilds();

  constructor(private readonly deps: InGameSessionDeps) {
    this.buildSlot = new DataSlot(deps.onChange);
    this.itemSlot = new DataSlot(deps.onChange);
    this.tierSlot = new DataSlot(deps.onChange);
  }

  /** Called during champ select, so the game starts with my champion and my chosen build. */
  remember(championId: ChampionId, role: Role, variantKey: string | null): void {
    this.picked = { championId, role, variantKey };
  }

  get active(): boolean {
    return this.stop !== null;
  }

  start(): void {
    if (this.stop) return;
    this.load();
    this.stop = this.deps.live.watch((game) => this.update(game));
  }

  /** The game is over, or a new champ select starts: nothing is kept. */
  end(): void {
    this.stop?.();
    this.stop = null;
    this.reading = null;
    this.stalled = false;
    this.picked = null;
    this.variantKey = null;
    this.skills = 0;
    this.pinned = null;
    this.asks = [];
    this.gameState = null;
    this.value = null;
    this.answers.clear();
    this.held.clear();
    this.samples = [];
    this.boots.clear();
    this.buildSlot.clear();
    this.itemSlot.clear();
    this.tierSlot.clear();
  }

  get game(): LiveGame | null {
    return this.reading;
  }
  get paused(): boolean {
    return this.stalled;
  }
  get history(): readonly { timeS: number; difference: number }[] {
    return this.samples;
  }
  /** What this game asks for, the most pressing first (D-139). */
  get needs(): readonly Need[] {
    return this.asks;
  }
  get state(): GameState | null {
    return this.gameState;
  }
  /** What to buy for this game with a build. The same answer until the next reading or fresher data. */
  ask(build: BuildVariant): Situational {
    const stats = this.itemStats;
    const known = this.answers.get(build.key);
    if (known?.build === build && known.stats === stats) return known.asked;
    const owned = new Set((this.reading && myPlayer(this.reading))?.items.map((item) => item.itemId));
    const held = this.held.get(build.key);
    const asked = situational(
      { needs: this.asks, value: this.value, ...(held ? { held } : {}) },
      build,
      stats,
      owned,
      this.deps.items(),
    );
    this.answers.set(build.key, { build, stats, asked });
    return asked;
  }
  get skillChoice(): number {
    return this.skills;
  }
  get pinnedItem(): ItemId | null {
    return this.pinned;
  }

  /** From the live data once it answers; champ select's pick before that. */
  get championId(): ChampionId | null {
    const key = this.reading && myPlayer(this.reading)?.championKey;
    return (key ? this.championByKey(key) : null) ?? this.picked?.championId ?? null;
  }

  championByKey(key: string): ChampionId | null {
    const wanted = key.toLowerCase();
    for (const champion of this.deps.champions().values()) {
      if (champion.key.toLowerCase() === wanted) return champion.id;
    }
    return null;
  }

  get role(): Role {
    return (this.reading && myPlayer(this.reading)?.role) || this.picked?.role || 'UTILITY';
  }

  /** With realistic win rates (D-150). */
  get builds(): BuildVariant[] | null {
    const builds = this.buildSlot.value?.data;
    if (!builds) return null;
    const mine = this.tierSlot.value?.data.find((stat) => stat.championId === this.championId);
    return this.realistic(builds, mine?.wr ?? null);
  }
  /** The filters the builds really come from; null until they are here. */
  get buildFilters(): Filters | null {
    return this.buildSlot.value?.effective ?? null;
  }
  /** The same for the item figures. */
  get itemFilters(): Filters | null {
    return this.itemSlot.value?.effective ?? null;
  }
  get loading(): boolean {
    return this.buildSlot.loading;
  }
  get itemStats(): ItemStats[] {
    return this.itemSlot.value?.data ?? NO_STATS;
  }

  /** The tab I chose, else the champ select's, else the recommended one. */
  get selected(): BuildVariant | null {
    const builds = this.builds;
    if (!builds) return null;
    const wanted = this.variantKey ?? this.picked?.variantKey;
    return builds.find((build) => build.key === wanted) ?? recommendedVariant(builds);
  }

  selectBuild(key: string): void {
    this.variantKey = key;
    this.skills = 0;
    this.deps.onChange();
  }
  selectSkillOrder(index: number): void {
    this.skills = index;
    this.deps.onChange();
  }
  pin(itemId: ItemId | null): void {
    this.pinned = itemId;
    this.deps.onChange();
  }

  /** Fresher data arrived for something shown. */
  dataUpdated(subject: unknown): void {
    if (!this.stop || subject !== this.championId) return;
    void this.buildSlot.reload();
    void this.itemSlot.reload();
  }

  private update(shown: LiveGame | null): void {
    if (!shown) {
      if (!this.reading || this.stalled) return;
      this.stalled = true;
      this.deps.onChange();
      return;
    }
    const game = withHiddenBoots(shown, this.boots, this.selected, this.deps.items());
    this.reading = game;
    this.stalled = false;
    this.gameState = readGame(game, this.deps.items());
    this.asks = gameNeeds(this.gameState, this.asks);
    this.value = this.gameState && gameValue(this.gameState, this.deps.items());
    for (const [key, { asked }] of this.answers) this.held.set(key, asked.picks);
    this.answers.clear();
    const last = this.samples[this.samples.length - 1];
    if (!last || game.gameTimeS - last.timeS >= HISTORY_EVERY_S) {
      this.samples.push({ timeS: game.gameTimeS, difference: teamGoldDifference(game, this.deps.items()) });
    }
    this.load();
    this.deps.onChange();
  }

  private load(): void {
    const championId = this.championId;
    if (championId === null) return;
    const query = { championId, role: this.role, filters: this.deps.filters() };
    const ask = `${championId}|${query.role}|${JSON.stringify(query.filters)}`;
    this.buildSlot.load(ask, () => this.deps.data.getBuildVariants(query));
    this.itemSlot.load(ask, () => this.deps.data.getItemStats(query));
    const { role, filters } = query;
    this.tierSlot.load(`${role}|${JSON.stringify(filters)}`, () =>
      this.deps.data.getTierList({ role, filters }),
    );
  }
}

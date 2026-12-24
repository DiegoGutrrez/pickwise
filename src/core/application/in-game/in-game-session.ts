/**
 * The game being played (in-game-design.md): the last live reading, the builds and item figures of my
 * champion, and what I picked on screen. All of it is forgotten when the game ends.
 */
import { recommendedVariant } from '../../domain/builds';
import { teamGoldDifference, myPlayer } from '../../domain/in-game';
import type { LiveGame } from '../../domain/live';
import type {
  BuildVariant,
  ChampionId,
  ChampionInfo,
  Filters,
  ItemId,
  ItemInfo,
  ItemStats,
  Role,
  Unsubscribe,
} from '../../domain/types';
import { DataSlot } from '../champ-select/data-slot';
import type { DataService } from '../data/data-service';
import type { LiveGamePort } from '../ports';

/** A point of the gold chart is kept at most this often, in game seconds. */
export const HISTORY_EVERY_S = 10;

export interface InGameSessionDeps {
  live: LiveGamePort;
  data: Pick<DataService, 'getBuildVariants' | 'getItemStats'>;
  champions: () => ReadonlyMap<ChampionId, ChampionInfo>;
  items: () => ReadonlyMap<ItemId, ItemInfo>;
  filters: () => Filters;
  onChange: () => void;
}

export class InGameSession {
  private stop: Unsubscribe | null = null;
  private reading: LiveGame | null = null;
  private stalled = false;
  /** What champ select left: my champion and the variant I was looking at. */
  private picked: { championId: ChampionId; role: Role; variantKey: string | null } | null = null;
  private variantKey: string | null = null;
  private skills = 0;
  private pinned: ItemId | null = null;
  private samples: { timeS: number; difference: number }[] = [];
  private readonly buildSlot: DataSlot<BuildVariant>;
  private readonly itemSlot: DataSlot<ItemStats>;

  constructor(private readonly deps: InGameSessionDeps) {
    this.buildSlot = new DataSlot(deps.onChange);
    this.itemSlot = new DataSlot(deps.onChange);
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
    this.samples = [];
    this.buildSlot.clear();
    this.itemSlot.clear();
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

  get builds(): BuildVariant[] | null {
    return this.buildSlot.value?.data ?? null;
  }
  get loading(): boolean {
    return this.buildSlot.loading;
  }
  get itemStats(): ItemStats[] {
    return this.itemSlot.value?.data ?? [];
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

  private update(game: LiveGame | null): void {
    if (!game) {
      if (!this.reading || this.stalled) return;
      this.stalled = true;
      this.deps.onChange();
      return;
    }
    this.reading = game;
    this.stalled = false;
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
  }
}

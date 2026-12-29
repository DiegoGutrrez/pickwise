/**
 * M12 · App service (architecture.md section 5). The single owner of the application state: it follows the
 * League client, answers every intent of the renderer and publishes one `AppState`.
 */
import type {
  BuildVariant,
  ChampionId,
  ChampionInfo,
  ChampionListEntry,
  Filters,
  HealthCheck,
  ItemId,
  ItemInfo,
  MatchupNote,
  Phase,
  Role,
  Settings,
  SettingsPatch,
  SourceId,
  Unsubscribe,
} from '../domain/types';
import { defaultSettings, isNewerPatch } from '../domain/settings';
import type {
  SourceHealthDto,
  AppState,
  DisplayView,
  ExternalLink,
  IntentName,
  IntentResult,
  RecordView,
  StaticBundle,
  ValidIntentPayload,
} from '../../shared/contract';
import type { ImportService } from './actions/import-service';
import { BuildSession } from './champ-select/build-session';
import { ChampSelectSession } from './champ-select/champ-select-session';
import type { DataService } from './data/data-service';
import { InGameSession } from './in-game/in-game-session';
import { IdleSession } from './personal/idle-session';
import type { PersonalService } from './personal/personal-service';
import type {
  AppUpdaterPort,
  ChampionListsRepo,
  Clock,
  IntentHandler,
  LeagueClientPort,
  LiveGamePort,
  Logger,
  NotesRepo,
  SettingsRepo,
  SourceCapabilities,
  SourceHealthRepo,
  StatePublisher,
  StaticDataPort,
} from './ports';
import { presentBuild } from './presenter/build-view';
import { presentInGame } from './presenter/in-game-view';
import { personalLists, presentChampSelect, type PresenterInput } from './presenter/champ-select-view';
import { sourceDetail, sourceHealth, sourceRoles, thresholdCounts } from './presenter/data-health';

const SCOPE = 'app';
/** Game data for the logic and the rune page names; the renderer asks for its own locale (D-032). */
const LOCALE = 'en_US';
/** The state is published at most once in this time. */
export const PUBLISH_INTERVAL_MS = 100;
/** The countdown of the build view moves once a second. */
const COUNTDOWN_MS = 1000;

/** What the app service asks of the window and the system. */
export interface AppShell {
  openExternal(link: ExternalLink): Promise<void>;
  displays(): DisplayView[];
  moveToDisplay(displayId: number): Promise<void> | void;
  applyInterfaceSize(size: Settings['window']['interfaceSize']): void;
  /** The small window with the progress of an update, in place of the main one, or the main one back (D-164). */
  showUpdateWindow(visible: boolean): void;
}

export interface AppServiceDeps {
  client: LeagueClientPort;
  live: LiveGamePort;
  data: DataService;
  personal: PersonalService;
  importer: ImportService;
  staticData: StaticDataPort & {
    bundle(locale: string): Promise<StaticBundle>;
    /** Newest first. */
    recentPatches(): Promise<string[]>;
  };
  /** What each source can answer, to tell the combined ones from the fallbacks. */
  capabilities: Readonly<Partial<Record<SourceId, SourceCapabilities>>>;
  settings: SettingsRepo;
  lists: ChampionListsRepo;
  notes: NotesRepo;
  health: SourceHealthRepo;
  publisher: StatePublisher;
  updater: AppUpdaterPort;
  shell: AppShell;
  clock: Clock;
  logger: Logger;
  appVersion: string;
}

type Handlers = { [K in IntentName]: (payload: ValidIntentPayload<K>) => Promise<IntentResult<K>> };
type VariantRef = ValidIntentPayload<'selectVariant'>;

export class AppService implements IntentHandler {
  private settings!: Settings;
  private phase: Phase = 'idle';
  private patch: string | null = null;
  private patches: string[] = [];
  /** The new patch to tell the user about, until they close the notice. */
  private patchNotice: string | null = null;
  /** The version of Pickwise whose notice the user closed. */
  private updateDismissed: string | null = null;
  /** The user asked for the update and has not closed its window. */
  private followsUpdate = false;
  private updateWindowShown = false;
  private restarting = false;
  private lists: ChampionListEntry[] = [];
  private notes: MatchupNote[] = [];
  private histories: Partial<Record<SourceId, HealthCheck[]>> = {};
  private readonly records = new Map<string, RecordView | null>();
  private champions: ChampionInfo[] = [];
  private items = new Map<ItemId, ItemInfo>();
  private refreshing = false;
  /** The locked champion *Import on lock in* already handled. */
  private lockHandled: ChampionId | null = null;

  private readonly session: ChampSelectSession;
  private readonly builds: BuildSession;
  private readonly idle: IdleSession;
  private readonly game: InGameSession;
  private readonly unsubscribes: Unsubscribe[] = [];
  private started = false;
  private publishTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private healthLoad: Promise<void> | null = null;
  private healthDirty = false;

  constructor(private readonly deps: AppServiceDeps) {
    this.session = new ChampSelectSession({
      data: deps.data,
      filters: () => this.filters(),
      duos: () => this.settings.duos,
      onChange: () => {
        this.importOnLockIn();
        this.loadHealth();
        this.publish();
      },
    });
    this.builds = new BuildSession({ importer: deps.importer, onChange: () => this.publish() });
    this.idle = new IdleSession({
      personal: deps.personal,
      data: deps.data,
      clock: deps.clock,
      logger: deps.logger,
      onChange: () => this.publish(),
      onSourcesAsked: () => this.loadHealth(),
    });
    this.game = new InGameSession({
      live: deps.live,
      data: deps.data,
      champions: () => new Map(this.champions.map((champion) => [champion.id, champion])),
      items: () => this.items,
      filters: () => this.filters(),
      onChange: () => this.publish(),
    });
  }

  /** Reads what is stored, follows the client and publishes the first state; the data arrives later. */
  async start(): Promise<void> {
    const { client, data, personal } = this.deps;
    [this.settings, this.lists, this.notes] = await Promise.all([
      this.deps.settings.get(),
      this.deps.lists.all(),
      this.deps.notes.all(),
    ]);
    this.started = true;
    this.unsubscribes.push(
      data.subscribe((update) => {
        this.session.dataUpdated(update);
        this.game.dataUpdated(update.key.subject);
        this.loadHealth();
        if (update.key.kind === 'tierList' && update.key.role === this.idle.trendRole) this.loadTrends();
      }),
      client.onStatus(() => this.publish()),
      client.onPhase((phase) => this.onPhase(phase)),
      client.onLobby((lobby) => this.idle.setLobby(lobby)),
      client.onMatchSearch((search) => this.idle.setSearch(search)),
      client.onGameEnded((gameId) => this.idle.gameEnded(gameId)),
      client.onChampSelect((snapshot) => {
        const wasActive = this.session.current !== null;
        const changed = this.session.update(snapshot);
        const active = this.session.current !== null;
        if (active !== wasActive) this.champSelectChanged(active);
        if (!changed) return;
        this.rememberPick();
        this.loadRecords();
        this.importOnLockIn();
        this.publish();
      }),
      personal.onChange(() => {
        this.records.clear();
        this.loadRecords();
        this.session.sync(); // my rank may change the tier filter
        void this.idle.loadGames();
        this.loadTrends();
        this.publish();
      }),
      this.deps.updater.onChange(() => {
        this.updateChanged();
        this.publish();
      }),
      personal.onGamesSync(() => this.publish()),
      personal.start(client),
    );
    this.publish();
    data.start().catch((error: unknown) => this.logError('Could not start the data service', error));
    this.loadHealth();
    void this.idle.loadGames();
    // The patch goes first: without it the data would be cached under an unknown patch.
    void this.loadStatic().then(() => {
      this.session.sync();
      this.publish();
      this.loadTrends();
    });
  }

  stop(): void {
    this.started = false;
    this.game.end();
    for (const unsubscribe of this.unsubscribes.splice(0)) unsubscribe();
    if (this.publishTimer) clearTimeout(this.publishTimer);
    if (this.countdownTimer) clearTimeout(this.countdownTimer);
    this.publishTimer = null;
    this.countdownTimer = null;
  }

  /** The window changed something of its own: its size, its place or the monitors. */
  async windowChanged(): Promise<void> {
    this.settings = await this.deps.settings.get();
    this.publish();
  }

  // ─── Intents ─────────────────────────────────────────────────────────────────────────────────────

  /** A failure is logged and rejected, so the renderer knows; the state stays as it was. */
  async handle<K extends IntentName>(name: K, payload: ValidIntentPayload<K>): Promise<IntentResult<K>> {
    try {
      return await this.handlers[name](payload);
    } catch (error) {
      this.logError(`The intent ${name} failed`, error);
      throw error;
    }
  }

  private readonly handlers: Handlers = {
    updateSettings: async (patch) => {
      const before = this.settings;
      this.settings = await this.deps.settings.update({
        ...patch,
        ...this.choosingPatch(patch.filters?.patch),
      });
      if (patch.window?.interfaceSize !== undefined) {
        this.deps.shell.applyInterfaceSize(this.settings.window.interfaceSize);
      }
      // Before publishing: the old duo's list must not show under the new one.
      if (patch.duos) this.session.sync();
      // The renderer shows the change as soon as this resolves, so the state goes out first.
      this.publishNow();
      if (patch.filters) this.session.sync();
      if (patch.sources) await this.sourcesChanged(before.sources, this.settings.sources);
      if (patch.filters || patch.sources || patch.thresholds) this.loadTrends();
    },
    setFilters: async (chosen) => {
      const filters = { ...chosen };
      // Picking what the default already gives keeps following my rank and the current patch.
      if (filters.tier === this.deps.personal.tierFor('fromRank')) filters.tier = 'fromRank';
      if (filters.patch === this.patch) filters.patch = null;
      this.settings = await this.deps.settings.update({ filters, ...this.choosingPatch(filters.patch) });
      this.session.sync();
      this.publish();
      this.loadTrends();
    },
    dismissPatchNotice: () => {
      this.patchNotice = null;
      this.publish();
      return Promise.resolve();
    },
    checkForUpdates: async () => {
      this.updateDismissed = null; // asked again: the notice comes back
      await this.deps.updater.check();
      this.publish();
    },
    installUpdate: async () => {
      this.updateDismissed = null;
      this.followsUpdate = true;
      await this.deps.updater.download();
    },
    dismissUpdate: () => {
      this.updateDismissed = this.deps.updater.current()?.version ?? null;
      this.publish();
      return Promise.resolve();
    },
    setSortMode: (sort) => {
      if (sort.list === 'counters') this.session.setCounterSort(sort.mode);
      // The *Personal* sort has no score yet, so it behaves as win rate (D-098).
      else this.session.setBlindSort(sort.mode === 'personal' ? 'winRate' : sort.mode);
      this.publish();
      return Promise.resolve();
    },
    selectIdleRole: async ({ role }) => {
      await this.idle.selectRole(role);
      // The renderer shows the change as soon as this resolves, so the state goes out first.
      this.publishNow();
      this.loadTrends();
    },
    selectIdleMode: async ({ mode }) => {
      await this.idle.selectMode(mode);
      this.publishNow();
    },
    setEnemyRole: ({ cellId, role }) => {
      this.session.setEnemyRole(cellId, role);
      this.loadRecords();
      this.publish();
      return Promise.resolve();
    },
    focusCandidate: ({ championId }) => {
      this.session.focus(championId);
      this.loadRecords();
      this.publish();
      return Promise.resolve();
    },
    setChampionList: async (entry) => {
      await this.deps.lists.set(entry);
      this.lists = await this.deps.lists.all();
      this.publish();
    },
    setNote: async ({ myChampionId, vsChampionId, text }) => {
      const key = { myChampionId, vsChampionId };
      if (text.trim() === '') await this.deps.notes.remove(key);
      else await this.deps.notes.set({ ...key, text, updatedAt: this.deps.clock.now().toISOString() });
      await this.reloadNotes();
    },
    deleteNote: async (key) => {
      await this.deps.notes.remove(key);
      await this.reloadNotes();
    },
    refreshData: () => this.refreshData(),
    selectVariant: ({ championId, variantKey }) => {
      this.variant({ championId, variantKey });
      this.builds.select(championId, variantKey);
      this.rememberPick();
      this.publish();
      return Promise.resolve();
    },
    editRunes: ({ championId, variantKey, runes }) => {
      this.variant({ championId, variantKey });
      this.builds.edit(championId, variantKey, runes);
      this.publish();
      return Promise.resolve();
    },
    resetRunes: ({ championId, variantKey }) => {
      this.builds.resetEdit(championId, variantKey);
      this.publish();
      return Promise.resolve();
    },
    importRunes: async (ref) => {
      const variant = this.variant(ref);
      await this.builds.importRunes(this.championName(ref.championId), variant);
    },
    importSpells: async ({ spells, ...ref }) => {
      this.variant(ref);
      await this.builds.importSpells(ref, spells, this.settings.build.flashKey);
    },
    selectLiveBuild: ({ variantKey }) => {
      this.game.selectBuild(variantKey);
      return Promise.resolve();
    },
    selectSkillOrder: ({ index }) => {
      this.game.selectSkillOrder(index);
      return Promise.resolve();
    },
    pinItem: ({ itemId }) => {
      this.game.pin(itemId);
      return Promise.resolve();
    },
    openExternal: ({ link }) => this.deps.shell.openExternal(link),
    moveToDisplay: async ({ displayId }) => {
      await this.deps.shell.moveToDisplay(displayId);
      await this.windowChanged();
    },
    getStaticBundle: ({ locale }) => this.deps.staticData.bundle(locale),
  };

  /** A variant on screen. The renderer can only name one that was just replaced. */
  private variant({ championId, variantKey }: VariantRef): BuildVariant {
    const found = this.session.variantsOf(championId)?.find((variant) => variant.key === variantKey);
    if (!found) throw new Error(`No variant ${variantKey} for champion ${championId}`);
    return found;
  }

  private async sourcesChanged(before: Settings['sources'], after: Settings['sources']): Promise<void> {
    const blocked = this.deps.data.blockedSources();
    for (const source of after.order) {
      if (after.enabled[source] && !before.enabled[source] && blocked.includes(source)) {
        await this.deps.data.unblock(source);
      }
    }
    void this.session.reload();
  }

  /** The refresh button and R (D-092): only in the idle view, where nothing is being decided. */
  private async refreshData(): Promise<void> {
    if (this.refreshing || this.session.current || this.phase === 'champSelect' || this.phase === 'inGame') {
      return;
    }
    this.refreshing = true;
    this.publish();
    try {
      await this.loadStatic();
      const filters = this.filters();
      const options = { refresh: true };
      await Promise.all([
        this.deps.data.getTierList({ role: 'UTILITY', filters }, options),
        this.deps.data.getRoleRates({ filters }, options),
        this.idle.refreshTrendList(filters),
      ]);
      await this.session.reload();
      this.loadTrends();
    } finally {
      this.refreshing = false;
      this.loadHealth();
      this.publish();
    }
  }

  // ─── Following the client ────────────────────────────────────────────────────────────────────────

  private onPhase(phase: Phase): void {
    this.phase = phase;
    if (phase !== 'champSelect' && this.session.update(null)) this.champSelectChanged(false);
    this.deps.data.setChampSelect(this.inChampSelect());
    this.idle.phaseChanged(phase);
    if (phase === 'inGame') this.game.start();
    else if (this.game.active) this.game.end();
    this.updateChanged();
    this.publish();
    void this.adoptNewPatch();
    if (phase === 'idle') this.loadTrends();
  }

  private champSelectChanged(active: boolean): void {
    this.deps.data.setChampSelect(active);
    this.builds.reset();
    this.lockHandled = null;
    // The app can be open for days: a new champ select checks the patch and the age of its lists.
    if (active) {
      this.game.end();
      void this.session.reload();
      void this.loadStatic().then(() => {
        this.session.sync();
        this.publish();
      });
    } else {
      void this.adoptNewPatch();
      this.loadTrends();
    }
  }

  /** What the game keeps from champ select: my champion and the build I was looking at. */
  private rememberPick(): void {
    const championId = this.session.locked;
    if (championId === null) return;
    const variants = this.session.variantsOf(championId);
    const shown = variants && this.builds.shownVariant(championId, variants);
    this.game.remember(championId, this.session.myRole(), shown?.key ?? null);
  }

  private inChampSelect(): boolean {
    return this.phase === 'champSelect' || this.session.current !== null;
  }

  // ─── A new version of Pickwise ───────────────────────────────────────────────────────────────────

  /** The user closed the update window: Pickwise comes back, and a download goes on in its card. */
  updateWindowClosed(): void {
    this.followsUpdate = false;
    this.updateWindowShown = false;
    this.deps.shell.showUpdateWindow(false);
  }

  /**
   * The user already said yes: Pickwise gives way to the window with the progress, comes back if a champ select
   * or a game needs it, and restarts as soon as the version is downloaded and there is nothing to interrupt.
   */
  private updateChanged(): void {
    const { updater, shell } = this.deps;
    const step = updater.current()?.step;
    if (step !== 'ready') this.restarting = false;
    if (this.restarting) return;
    const needed = this.phase === 'readyCheck' || this.busy();
    const restart = step === 'ready' && !needed;
    if (restart) this.followsUpdate = true;
    if (step === 'failed' && needed) this.followsUpdate = false; // told later by the card, not by a window

    const visible = this.followsUpdate && !needed && step !== undefined && step !== 'available';
    if (visible !== this.updateWindowShown) {
      this.updateWindowShown = visible;
      shell.showUpdateWindow(visible);
    }
    if (restart) {
      this.restarting = true;
      updater.restart();
    }
  }

  private shownUpdate(): AppState['update'] {
    const update = this.deps.updater.current();
    if (!update || update.version === this.updateDismissed) return null;
    return this.busy() && !this.restarting ? null : update;
  }

  private busy(): boolean {
    return this.inChampSelect() || this.phase === 'inGame';
  }

  // ─── A new patch ─────────────────────────────────────────────────────────────────────────────────

  /**
   * A patch newer than the last one seen puts the patch filter back on the current one and says so (D-096).
   * On the first run it is only remembered. Never in champ select: it is done once that ends.
   */
  private async adoptNewPatch(): Promise<void> {
    const current = this.patch;
    if (current === null || this.inChampSelect() || !this.isUnseenPatch(current)) return;
    const firstRun = this.settings.seen.patch === null;
    try {
      this.settings = await this.deps.settings.update({
        seen: { patch: current },
        ...(!firstRun && { filters: { patch: null } }),
      });
    } catch (error) {
      this.logError('Could not save the new patch', error); // tried again the next time
      return;
    }
    if (!firstRun) this.patchNotice = current;
    this.session.sync();
    this.publish();
  }

  private isUnseenPatch(patch: string): boolean {
    const seen = this.settings.seen.patch;
    return seen === null || isNewerPatch(patch, seen);
  }

  /** A patch picked by hand is the user's choice for the current patch: it is not switched back later. */
  private choosingPatch(chosen: string | null | undefined): SettingsPatch {
    if (chosen === undefined) return {};
    if (chosen !== null) this.patchNotice = null;
    return this.patch !== null && this.isUnseenPatch(this.patch) ? { seen: { patch: this.patch } } : {};
  }

  private importOnLockIn(): void {
    const { locked } = this.session;
    if (locked === this.lockHandled) return;
    if (locked === null) {
      this.lockHandled = null;
      return;
    }
    const variants = this.session.variantsOf(locked);
    const variant = variants && this.builds.shownVariant(locked, variants);
    if (!variant) return; // its build is still loading, or there is none
    this.lockHandled = locked;
    this.builds
      .importOnLockIn(this.championName(locked), variant, this.settings)
      .catch((error: unknown) => this.logError('Import on lock in failed', error));
  }

  // ─── Data around the champ select ────────────────────────────────────────────────────────────────

  private filters(): Filters {
    const { tier, region, patch } = this.settings.filters;
    // A saved patch that is now the current one, or too old to be offered, gives way to the current patch.
    const offered = this.patches.length === 0 || (patch !== null && this.patches.includes(patch));
    return {
      tier: this.deps.personal.tierFor(tier),
      region,
      patch: offered && patch !== this.patch ? patch : null,
    };
  }

  /** The patch, champion names and items. What fails is asked again the next time. */
  private async loadStatic(): Promise<void> {
    const { staticData, data } = this.deps;
    const attempt = async (what: string, run: () => Promise<void>): Promise<void> => {
      try {
        await run();
      } catch (error) {
        this.logError(`Could not read ${what}`, error);
      }
    };
    await attempt('the current patch', async () => {
      this.patch = await staticData.currentPatch();
      data.setCurrentPatch(this.patch);
    });
    await this.adoptNewPatch();
    await Promise.all([
      attempt('the recent patches', async () => {
        this.patches = await staticData.recentPatches();
      }),
      attempt('the champions', async () => {
        this.champions = await staticData.champions(LOCALE);
      }),
      attempt('the items', async () => {
        const items = await staticData.items(LOCALE);
        this.items = new Map(items.map((item) => [item.id, item]));
      }),
    ]);
  }

  private championName(championId: ChampionId): string {
    return this.champions.find((champion) => champion.id === championId)?.name ?? String(championId);
  }

  private async reloadNotes(): Promise<void> {
    this.notes = await this.deps.notes.all();
    this.publish();
  }

  /** My results of the focused and the locked champion against the enemy laner. */
  private loadRecords(): void {
    const vsChampionId = this.session.enemyLaner();
    if (vsChampionId === null) return;
    for (const myChampionId of new Set([this.session.focused, this.session.locked])) {
      if (myChampionId === null) continue;
      const role = this.session.myRole();
      const key = recordKey(role, myChampionId, vsChampionId);
      if (this.records.has(key)) continue;
      this.records.set(key, null);
      this.deps.personal
        .matchupRecord({ role, myChampionId, vsChampionId })
        .then(({ wins, losses }) => {
          if (wins + losses === 0) return;
          this.records.set(key, { wins, losses });
          this.publish();
        })
        .catch((error: unknown) => {
          this.records.delete(key);
          this.logError('Could not read my matchup record', error);
        });
    }
  }

  /** The checks of every source, once the data service has written them. Calls made together share a read. */
  private loadHealth(): void {
    this.healthDirty = true;
    this.healthLoad ??= this.readHealth()
      .catch((error: unknown) => this.logError('Could not read the health of the sources', error))
      .finally(() => (this.healthLoad = null));
  }

  private async readHealth(): Promise<void> {
    while (this.healthDirty && this.started) {
      this.healthDirty = false;
      await this.deps.data.settled();
      for (const source of this.settings.sources.order) {
        this.histories[source] = await this.deps.health.history(source);
      }
      this.publish();
    }
  }

  /** The idle view's trends: only while idle, where nothing is being decided and the data may be refreshed. */
  private loadTrends(): void {
    if (!this.started || this.inChampSelect() || this.phase === 'inGame') return;
    const previousPatch =
      this.patch === null ? undefined : this.patches[this.patches.indexOf(this.patch) + 1];
    if (this.patch === null || !previousPatch || !this.patches.includes(this.patch)) return;
    const { sources, thresholds } = this.settings;
    void this.idle.loadTrends({
      filters: this.filters(),
      patch: this.patch,
      previousPatch,
      enabled: sources.enabled.lolalytics,
      minSharePct: thresholds.minSharePct,
    });
  }

  // ─── Publishing ──────────────────────────────────────────────────────────────────────────────────

  /** Publishes now, or once the current interval ends if something was published in it. */
  private publish(): void {
    if (!this.started) return;
    if (this.publishTimer) this.dirty = true;
    else this.publishNow();
  }

  private publishNow(): void {
    if (this.publishTimer) clearTimeout(this.publishTimer);
    this.dirty = false;
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null;
      if (this.dirty) this.publishNow();
    }, PUBLISH_INTERVAL_MS);

    let state: AppState;
    try {
      state = this.state();
      this.deps.publisher.publish(state);
    } catch (error) {
      this.logError('Could not publish the state', error);
      return;
    }
    if (this.countdownTimer) clearTimeout(this.countdownTimer);
    this.countdownTimer = state.build?.finalizationMs ? setTimeout(() => this.publish(), COUNTDOWN_MS) : null;
  }

  private state(): AppState {
    const { settings, session, deps } = this;
    const now = deps.clock.now();
    const filters = this.filters();
    const shown = session.shownData();
    const blocked = deps.data.blockedSources();
    const input: PresenterInput = {
      session,
      builds: this.builds,
      settings,
      lists: this.lists,
      notes: this.notes,
      record: (mine, enemy) => this.records.get(recordKey(session.myRole(), mine, enemy)) ?? null,
      items: this.items,
      champions: new Map(this.champions.map((champion) => [champion.id, champion])),
      now,
    };
    return {
      phase: this.phase,
      client: { status: deps.client.status() },
      filters: {
        tier: filters.tier,
        region: filters.region,
        patch: filters.patch ?? this.patch,
        defaults: {
          tier: deps.personal.tierFor('fromRank'),
          region: defaultSettings().filters.region,
        },
      },
      data: {
        sources: sourceRoles(settings.sources, (source) => this.lacks(source, filters)).map((entry) =>
          sourceHealth(
            entry,
            settings.sources.enabled[entry.source],
            this.histories[entry.source] ?? [],
            blocked.includes(entry.source),
            this.deps.data.matchesOf(entry.source, filters),
          ),
        ),
        oldestFetchedAt: shown.oldest,
        stale: shown.stale,
        refreshing: this.refreshing,
      },
      settings,
      patchNotice: this.patchNotice,
      update: this.shownUpdate(),
      updateCheck: {
        status: deps.updater.lastCheck(),
        found: deps.updater.current()?.version ?? null,
      },
      champSelect: presentChampSelect(input),
      build: presentBuild(input),
      inGame: this.phase === 'inGame' ? presentInGame(this.game, this.items) : null,
      idle: session.current
        ? null
        : this.idle.view({ clientStatus: deps.client.status(), phase: this.phase, lists: this.lists }),
      ...(this.patches.length > 0 && { availablePatches: this.patches }),
      sourceDetails: Object.fromEntries(
        Object.entries(this.histories).map(([source, history]) => [source, sourceDetail(history, now)]),
      ),
      personalLists: personalLists(this.lists),
      notes: this.notes,
      thresholdCounts: thresholdCounts(
        settings.thresholds,
        session.supportTierList()?.data ?? null,
        session.counterStats(),
      ),
      displays: deps.shell.displays(),
      appVersion: deps.appVersion,
    };
  }

  /** Which of these filters the source cannot answer itself, so it is not merged (D-029, D-037). */
  private lacks(source: SourceId, { tier, region, patch }: Filters): SourceHealthDto['lacks'] {
    const query = this.deps.capabilities[source]?.queries.tierList;
    if (!query?.tiers.includes(tier)) return 'rank';
    if (!query.regions.includes(region)) return 'region';
    return patch === null || query.patches === 'any' ? null : 'patch';
  }

  private logError(message: string, error: unknown): void {
    this.deps.logger.error(SCOPE, message, {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

const recordKey = (role: Role, mine: ChampionId, enemy: ChampionId): string => `${role}|${mine}|${enemy}`;

import { rememberedBuilds } from '../../domain/build-rates';
import { allyChampion, enemyChampion, myCell, reduceChampSelect } from '../../domain/champ-select';
import { duoCell, duoRole, roleOfMine } from '../../domain/duo';
import { buildPanel } from '../../domain/panel';
import { enemyRoleOdds, guessEnemyRoles, type RoleAssignment, type RoleOverrides } from '../../domain/roles';
import {
  ROLES,
  type BlindSort,
  type BuildVariant,
  type ChampionId,
  type ChampionListEntry,
  type ChampSelectSnapshot,
  type ChampSelectState,
  type CounterSort,
  type Filters,
  type ItemStats,
  type MergedStat,
  type PanelData,
  type Role,
  type RoleRates,
  type Settings,
} from '../../domain/types';
import type { DataService, DataUpdate } from '../data/data-service';
import type { CacheKey } from '../ports';
import { DataSlot, type SlotData } from './data-slot';

/** Enemies with at least this chance of playing my role get their matchups loaded ahead (M10). */
export const PREFETCH_LANER_CHANCE = 0.1;

export interface ChampSelectSessionDeps {
  data: Pick<
    DataService,
    'getTierList' | 'getRoleRates' | 'getMatchups' | 'getSynergies' | 'getBuildVariants' | 'getItemStats'
  >;
  /** The filters in use now. */
  filters: () => Filters;
  /** Who my duo is in each role, from the settings. */
  duos: () => Settings['duos'];
  /** Something the views show may have changed. */
  onChange: () => void;
}

/**
 * The live champ select: the reduced state, the user's choices in it (roles, focus, sorts) and the data they
 * ask for. It decides what to ask and keeps the answers; the presenter turns them into views.
 *
 * The support tier list and the role rates do not depend on the champ select, so they are kept ready at all
 * times: the settings and a support's blind list use the first, and the first enemy pick needs the second.
 * In any other role, the blind list is that role's tier list, asked for in champ select.
 */
export class ChampSelectSession {
  private state: ChampSelectState | null = null;
  private timer: { remainingMs: number; at: number } | null = null;
  private overrides: RoleOverrides = {};
  private focusId: ChampionId | null = null;
  private lockedId: ChampionId | null = null;
  private counterSort: CounterSort | undefined;
  private blindSort: BlindSort | undefined;

  private readonly tierList: DataSlot<MergedStat>;
  /** My role's tier list, when I am not the support. */
  private readonly roleTierList: DataSlot<MergedStat>;
  private readonly roleRates: DataSlot<RoleRates>;
  private readonly counters: DataSlot<MergedStat>;
  private readonly duos: DataSlot<MergedStat>;
  /** Once I lock, the matchups of the enemies in the other roles, by role (D-149). */
  private readonly lanes = new Map<Role, DataSlot<MergedStat>>();
  /** The builds of the focused and the locked champion, by champion. */
  private readonly builds = new Map<ChampionId, DataSlot<BuildVariant>>();
  private readonly realistic = new Map<ChampionId, ReturnType<typeof rememberedBuilds>>();
  /** The item figures of the locked champion, for its situational items. */
  private readonly items: DataSlot<ItemStats>;
  private readonly prefetched = new Set<string>();

  constructor(private readonly deps: ChampSelectSessionDeps) {
    const changed = (): void => deps.onChange();
    this.tierList = new DataSlot(changed);
    this.roleTierList = new DataSlot(changed);
    this.roleRates = new DataSlot(() => {
      this.sync(); // the guess of the enemy roles may change
      changed();
    });
    this.counters = new DataSlot(changed);
    this.items = new DataSlot(changed);
    this.duos = new DataSlot(changed);
  }

  // ── What the League client says ──────────────────────────────────────────────────────────────────

  /** A champ select update. Null when it ends. True when something other than the timer changed. */
  update(snapshot: ChampSelectSnapshot | null): boolean {
    if (snapshot === null) return this.reset();
    this.timer = { remainingMs: snapshot.timer.remainingMs, at: Date.parse(snapshot.receivedAt) };
    const next = reduceChampSelect(snapshot, this.state);
    if (next === this.state) return false;
    this.state = next;

    // After I lock, the matchup panel follows my pick, also when a trade changes it (ui-window.md).
    const locked = myCell(next)?.championId ?? null;
    if (locked !== this.lockedId) {
      this.lockedId = locked;
      if (locked !== null) this.focusId = locked;
    }
    this.sync();
    return true;
  }

  /** Overrides, focus and sorts belong to one champ select. */
  private reset(): boolean {
    if (this.state === null) return false;
    this.state = null;
    this.timer = null;
    this.overrides = {};
    this.focusId = null;
    this.lockedId = null;
    this.counterSort = undefined;
    this.blindSort = undefined;
    this.roleTierList.clear();
    this.counters.clear();
    this.duos.clear();
    for (const slot of this.lanes.values()) slot.clear();
    this.lanes.clear();
    for (const slot of this.builds.values()) slot.clear();
    this.builds.clear();
    this.realistic.clear();
    this.items.clear();
    this.prefetched.clear();
    return true;
  }

  // ── What the user chooses ────────────────────────────────────────────────────────────────────────

  /** Sets an enemy's role (D-025). Whoever had that role takes the one this enemy leaves. */
  setEnemyRole(cellId: number, role: Role | null): void {
    if (!this.state?.enemies.some((cell) => cell.cellId === cellId)) return;
    const roles = this.roles();
    const overrides: RoleOverrides = { ...this.overrides };
    if (role === null) {
      delete overrides[cellId];
    } else {
      const other = this.state.enemies.find((cell) => cell.cellId !== cellId && roles[cell.cellId] === role);
      const left = roles[cellId];
      // An empty cell takes whatever is left over on its own: pinning it would guess for the player to come.
      if (other && left && (enemyChampion(other) !== null || overrides[other.cellId] !== undefined)) {
        overrides[other.cellId] = left;
      }
      overrides[cellId] = role;
    }
    this.overrides = overrides;
    this.sync();
  }

  focus(championId: ChampionId | null): void {
    if (this.state === null) return;
    this.focusId = championId;
    this.sync();
  }

  setCounterSort(sort: CounterSort): void {
    this.counterSort = sort;
  }

  setBlindSort(sort: BlindSort): void {
    this.blindSort = sort;
  }

  // ── What the presenter reads ─────────────────────────────────────────────────────────────────────

  get current(): ChampSelectState | null {
    return this.state;
  }

  get focused(): ChampionId | null {
    return this.focusId;
  }

  /** The champion I locked. */
  get locked(): ChampionId | null {
    return this.lockedId;
  }

  get manualRoles(): Readonly<RoleOverrides> {
    return this.overrides;
  }

  get sorts(): { counters: CounterSort | undefined; blind: BlindSort | undefined } {
    return { counters: this.counterSort, blind: this.blindSort };
  }

  /** Milliseconds until the game starts; null before the last phase of champ select. */
  finalizationMs(now: number): number | null {
    if (!this.state || !this.timer) return null;
    if (this.state.timerPhase === 'GAME_STARTING') return 0;
    if (this.state.timerPhase !== 'FINALIZATION') return null;
    return Math.max(0, this.timer.remainingMs - Math.max(0, now - this.timer.at));
  }

  roles(): RoleAssignment {
    if (!this.state) return {};
    return guessEnemyRoles(this.state.enemies, this.roleRates.value?.data ?? [], this.overrides);
  }

  /** The enemy in my role. */
  enemyLaner(): ChampionId | null {
    return this.enemyIn(this.myRole());
  }

  private enemyIn(role: Role, roles = this.roles()): ChampionId | null {
    const cell = this.state?.enemies.find((enemy) => roles[enemy.cellId] === role);
    return cell ? enemyChampion(cell) : null;
  }

  /** The ally the client puts in a role. Without roles (blind pick) nobody: who plays where is unknown. */
  private allyIn(role: Role): ChampionId | null {
    const cell = this.state?.myTeam.find((ally) => ally.assignedRole === role);
    return cell ? allyChampion(cell) : null;
  }

  /** My team's champion of a role against the enemy's, once I lock (D-149). */
  laneMatchup(role: Role): { stat: MergedStat | null; loading: boolean } {
    const ally = this.allyIn(role);
    if (ally === null || this.enemyIn(role) === null) return { stat: null, loading: false };
    const slot = role === this.myRole() ? this.counters : this.lanes.get(role);
    return {
      stat: slot?.value?.data.find((stat) => stat.championId === ally) ?? null,
      loading: slot?.loading ?? false,
    };
  }

  /** The role my duo plays (D-117). */
  duoRole(): Role {
    return duoRole(this.myRole(), this.deps.duos());
  }

  /** My duo's cell. */
  duo(): { cellId: number; championId: ChampionId | null; role: Role } | null {
    if (!this.state) return null;
    const role = this.duoRole();
    const cell = duoCell(this.state, role);
    return cell ? { cellId: cell.cellId, championId: allyChampion(cell), role } : null;
  }

  /** The role the client gave me; support when it gives none. */
  myRole(): Role {
    return roleOfMine(this.state);
  }

  supportTierList(): SlotData<MergedStat> | null {
    return this.tierList.value;
  }

  private blindList(): DataSlot<MergedStat> {
    return this.myRole() === 'UTILITY' ? this.tierList : this.roleTierList;
  }

  /** The champions played in my role, from its tier list; empty until it loads. */
  roleChampions(minSharePct: number): Set<ChampionId> {
    const stats = this.blindList().value?.data ?? [];
    return new Set(
      stats
        .filter((stat) => stat.share === null || 100 * stat.share >= minSharePct)
        .map((stat) => stat.championId),
    );
  }

  panel(settings: Settings, lists: readonly ChampionListEntry[]): PanelData | null {
    if (!this.state) return null;
    const shown = this.shownData();
    return buildPanel({
      state: this.state,
      roles: this.roles(),
      overrides: this.overrides,
      counters: this.counters.value?.data ?? null,
      duos: this.duos.value?.data ?? null,
      tierList: this.blindList().value?.data ?? null,
      settings,
      lists,
      ...(this.counterSort && { counterSort: this.counterSort }),
      ...(this.blindSort && { blindSort: this.blindSort }),
      dataAge: { oldest: shown.oldest, sources: [], stale: shown.stale },
    });
  }

  /** Which columns have nothing to show yet (D-048). */
  loading(): { counters: boolean; duos: boolean } {
    return {
      counters: this.enemyLaner() === null ? this.blindList().loading : this.counters.loading,
      duos: this.duos.loading,
    };
  }

  /** The age of the data on screen: the lists in champ select, the tier list otherwise. */
  shownData(): { oldest: string | null; stale: boolean } {
    const main = this.state && this.enemyLaner() !== null ? this.counters : this.blindList();
    const slots = [main.value, this.duos.value].filter((slot) => slot !== null);
    const oldest = slots.map((slot) => slot.fetchedAt).sort()[0] ?? null;
    return { oldest, stale: slots.some((slot) => slot.stale) };
  }

  /** The build variants of the focused or locked champion, with realistic win rates; null while they load. */
  variantsOf(championId: ChampionId): BuildVariant[] | null {
    const slot = this.builds.get(championId);
    if (!slot || slot.loading) return null;
    const variants = slot.value?.data;
    if (!variants) return [];
    let realistic = this.realistic.get(championId);
    if (!realistic) this.realistic.set(championId, (realistic = rememberedBuilds()));
    return realistic(variants, this.usualWinRate(championId));
  }

  /** The filters the builds of a champion really come from; null while they load. */
  buildFilters(championId: ChampionId): Filters | null {
    return this.builds.get(championId)?.value?.effective ?? null;
  }

  /** What a champion wins in my role, as in the blind list; null when the list does not have it. */
  private usualWinRate(championId: ChampionId): number | null {
    return this.blindList().value?.data.find((stat) => stat.championId === championId)?.wr ?? null;
  }

  /** The item figures of the locked champion; empty while they load. */
  get itemStats(): ItemStats[] {
    return this.items.value?.data ?? [];
  }

  /** The enemy laner's matchups before ranking, for the threshold counts. */
  counterStats(): { stats: MergedStat[]; vsChampionId: ChampionId } | null {
    const vsChampionId = this.enemyLaner();
    const stats = this.counters.value?.data;
    return stats && vsChampionId !== null ? { stats, vsChampionId } : null;
  }

  // ── Data ─────────────────────────────────────────────────────────────────────────────────────────

  /** Asks for what the current state and filters need. Asking for what is already there does nothing. */
  sync(): void {
    const { data } = this.deps;
    const filters = this.deps.filters();
    const f = `${filters.tier}|${filters.region}|${filters.patch ?? ''}`;

    this.tierList.load(f, () => data.getTierList({ role: 'UTILITY', filters }));
    this.roleRates.load(f, () => data.getRoleRates({ filters }));
    if (!this.state) return;

    const mine = this.myRole();
    if (mine === 'UTILITY') this.roleTierList.clear();
    else this.roleTierList.load(`${mine}|${f}`, () => data.getTierList({ role: mine, filters }));

    const matchups = (championId: ChampionId) =>
      data.getMatchups({ championId, role: mine, opponentRole: mine, filters });
    const laner = this.enemyLaner();
    if (laner === null) this.counters.clear();
    else this.counters.load(`${laner}|${mine}|${f}`, () => matchups(laner));

    const duo = this.duo();
    if (!duo || duo.championId === null) {
      this.duos.clear();
    } else {
      const { championId, role } = duo;
      this.duos.load(`${championId}|${role}|${mine}|${f}`, () =>
        data.getSynergies({ championId, role, allyRole: mine, filters }),
      );
    }

    const odds = enemyRoleOdds(this.state.enemies, this.roleRates.value?.data ?? [], this.overrides);
    for (const cell of this.state.enemies) {
      const championId = enemyChampion(cell);
      const chance = odds[cell.cellId]?.[mine] ?? 0;
      if (championId === null || championId === laner || chance < PREFETCH_LANER_CHANCE) continue;
      const key = `${championId}|${mine}|${f}`;
      if (this.prefetched.has(key)) continue;
      this.prefetched.add(key);
      void matchups(championId).catch(() => undefined); // only to have it in the cache
    }

    const wanted = new Set([this.focusId, this.lockedId].filter((id) => id !== null));
    for (const [championId, slot] of this.builds) {
      if (wanted.has(championId)) continue;
      slot.clear();
      this.builds.delete(championId);
    }
    for (const championId of wanted) {
      let slot = this.builds.get(championId);
      if (!slot) this.builds.set(championId, (slot = new DataSlot(() => this.deps.onChange())));
      slot.load(`${mine}|${f}`, () => data.getBuildVariants({ championId, role: mine, filters }));
    }

    const locked = this.lockedId;
    if (locked === null) this.items.clear();
    else {
      this.items.load(`${locked}|${mine}|${f}`, () =>
        data.getItemStats({ championId: locked, role: mine, filters }),
      );
    }
    this.syncLanes(filters, f);
  }

  /** The other lanes, last, so they never delay my own data. Only once I lock: no view shows them before. */
  private syncLanes(filters: Filters, f: string): void {
    const roles = this.roles();
    for (const role of ROLES) {
      const enemy = this.enemyIn(role, roles);
      if (this.lockedId === null || role === this.myRole() || enemy === null || this.allyIn(role) === null) {
        this.lanes.get(role)?.clear();
        this.lanes.delete(role);
        continue;
      }
      let slot = this.lanes.get(role);
      if (!slot) this.lanes.set(role, (slot = new DataSlot(() => this.deps.onChange())));
      slot.load(`${enemy}|${f}`, () =>
        this.deps.data.getMatchups({ championId: enemy, role, opponentRole: role, filters }),
      );
    }
  }

  /** Fresher data arrived (the data service refreshed it in the background): read again what is on screen. */
  dataUpdated({ key }: DataUpdate): void {
    void this.slotOf(key)?.reload();
  }

  /** Reads everything on screen again, for example when the sources to combine change. */
  async reload(): Promise<void> {
    await Promise.all(
      [
        this.tierList,
        this.roleTierList,
        this.roleRates,
        this.counters,
        this.duos,
        this.items,
        ...this.lanes.values(),
        ...this.builds.values(),
      ].map((slot) => slot.reload()),
    );
  }

  private slotOf(
    key: CacheKey,
  ): DataSlot<MergedStat> | DataSlot<RoleRates> | DataSlot<BuildVariant> | DataSlot<ItemStats> | undefined {
    switch (key.kind) {
      case 'tierList':
        return key.role === 'UTILITY' ? this.tierList : this.roleTierList;
      case 'roleRates':
        return this.roleRates;
      case 'matchups':
        if (key.role === null || key.subject !== this.enemyIn(key.role)) return undefined;
        return key.role === this.myRole() ? this.counters : this.lanes.get(key.role);
      case 'synergies':
        return key.subject === this.duo()?.championId ? this.duos : undefined;
      case 'builds':
        return key.subject === null ? undefined : this.builds.get(key.subject);
      case 'itemStats':
        return key.subject === this.lockedId ? this.items : undefined;
      default:
        return undefined;
    }
  }
}

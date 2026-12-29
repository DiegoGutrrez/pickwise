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

/** One champion of the draft as the champion sheet sees it: how the sheet's champion does against or with it. */
export interface SheetPair {
  role: Role;
  championId: ChampionId | null;
  /** From the sheet champion's side; null without data. */
  stat: MergedStat | null;
  loading: boolean;
}

export interface SheetData {
  championId: ChampionId;
  /** Their team, one per role, and mine without me. */
  enemies: SheetPair[];
  allies: SheetPair[];
  /** Its matchups in my role and its synergies with my duo's role; null while they load. */
  matchups: MergedStat[] | null;
  synergies: MergedStat[] | null;
}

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
  /** The champion whose sheet was asked for: the last one clicked, whatever the focus follows later. */
  private sheetId: ChampionId | null = null;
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
  /** The champion sheet: its own matchups and synergies… */
  private readonly sheetMatchups: DataSlot<MergedStat>;
  private readonly sheetSynergies: DataSlot<MergedStat>;
  /** …and those of the draft by role, asked from their side, so they serve every champion clicked. */
  private readonly foes = new Map<Role, DataSlot<MergedStat>>();
  private readonly mates = new Map<Role, DataSlot<MergedStat>>();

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
    this.sheetMatchups = new DataSlot(changed);
    this.sheetSynergies = new DataSlot(changed);
  }

  // ── What the League client says ──────────────────────────────────────────────────────────────────

  /** A champ select update. Null when it ends. True when something other than the timer changed. */
  update(snapshot: ChampSelectSnapshot | null): boolean {
    if (snapshot === null) return this.reset();
    this.timer = { remainingMs: snapshot.timer.remainingMs, at: Date.parse(snapshot.receivedAt) };
    const next = reduceChampSelect(snapshot, this.state);
    if (next === this.state) return false;
    this.state = next;

    // After I lock, the focus follows my pick, also when a trade changes it (ui-window.md).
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
    this.sheetId = null;
    this.sheetMatchups.clear();
    this.sheetSynergies.clear();
    for (const slot of [...this.foes.values(), ...this.mates.values()]) slot.clear();
    this.foes.clear();
    this.mates.clear();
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
    this.sheetId = championId;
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

  /** What the champion sheet shows; null until a champion is clicked. */
  sheet(): SheetData | null {
    const championId = this.sheetId;
    if (!this.state || championId === null) return null;
    const mine = this.myRole();
    const roles = this.roles();
    const duo = this.duoRole();
    const pair = (
      role: Role,
      other: ChampionId | null,
      slot: DataSlot<MergedStat> | undefined,
      find: ChampionId,
    ): SheetPair => ({
      role,
      championId: other,
      stat: other === null ? null : (slot?.value?.data.find((stat) => stat.championId === find) ?? null),
      loading: other !== null && (slot?.loading ?? false),
    });
    return {
      championId,
      enemies: ROLES.map((role) =>
        pair(
          role,
          this.enemyIn(role, roles),
          role === mine ? this.counters : this.foes.get(role),
          championId,
        ),
      ),
      // With my duo, its synergies list the champions of my role; so do the others'.
      allies: ROLES.filter((role) => role !== mine).map((role) =>
        pair(
          role,
          role === duo ? (this.duo()?.championId ?? null) : this.allyIn(role),
          role === duo ? this.duos : this.mates.get(role),
          championId,
        ),
      ),
      matchups: this.sheetMatchups.value?.data ?? (this.sheetMatchups.loading ? null : []),
      synergies: this.sheetSynergies.value?.data ?? (this.sheetSynergies.loading ? null : []),
    };
  }

  /** My role's tier list, for the champion sheet's header. */
  roleStats(): MergedStat[] {
    return this.blindList().value?.data ?? [];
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
    this.syncSheet(filters, f);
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

  /** Nothing is asked until a champion is clicked. */
  private syncSheet(filters: Filters, f: string): void {
    const championId = this.sheetId;
    if (championId === null) return;
    const { data } = this.deps;
    const mine = this.myRole();
    const duo = this.duoRole();
    this.sheetMatchups.load(`${championId}|${mine}|${f}`, () =>
      data.getMatchups({ championId, role: mine, opponentRole: mine, filters }),
    );
    this.sheetSynergies.load(`${championId}|${mine}|${duo}|${f}`, () =>
      data.getSynergies({ championId, role: mine, allyRole: duo, filters }),
    );
    const roles = this.roles();
    for (const role of ROLES) {
      if (role === mine) continue;
      this.loadByRole(this.foes, role, this.enemyIn(role, roles), `${mine}|${f}`, (enemy) =>
        data.getMatchups({ championId: enemy, role, opponentRole: mine, filters }),
      );
      // My duo's synergies are already loaded for the duos list.
      this.loadByRole(this.mates, role, role === duo ? null : this.allyIn(role), `${mine}|${f}`, (ally) =>
        data.getSynergies({ championId: ally, role, allyRole: mine, filters }),
      );
    }
  }

  private loadByRole(
    slots: Map<Role, DataSlot<MergedStat>>,
    role: Role,
    championId: ChampionId | null,
    ask: string,
    fetch: (championId: ChampionId) => ReturnType<ChampSelectSessionDeps['data']['getMatchups']>,
  ): void {
    if (championId === null) {
      slots.get(role)?.clear();
      slots.delete(role);
      return;
    }
    let slot = slots.get(role);
    if (!slot) slots.set(role, (slot = new DataSlot(() => this.deps.onChange())));
    slot.load(`${championId}|${ask}`, () => fetch(championId));
  }

  /** Fresher data arrived (the data service refreshed it in the background): read again what is on screen. */
  dataUpdated({ key }: DataUpdate): void {
    for (const slot of this.slotsOf(key)) void slot.reload();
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
        this.sheetMatchups,
        this.sheetSynergies,
        ...this.foes.values(),
        ...this.mates.values(),
      ].map((slot) => slot.reload()),
    );
  }

  private slotsOf(key: CacheKey): { reload: () => Promise<void> }[] {
    const found = (...slots: (DataSlot<MergedStat> | undefined | false)[]) => slots.filter((slot) => !!slot);
    const { role, otherRole, subject } = key;
    switch (key.kind) {
      case 'tierList':
        return [role === 'UTILITY' ? this.tierList : this.roleTierList];
      case 'roleRates':
        return [this.roleRates];
      case 'matchups': {
        if (role === null) return [];
        const mine = this.myRole();
        const laner = subject === this.enemyIn(role);
        if (role === mine) {
          return found(laner && this.counters, subject === this.sheetId && this.sheetMatchups);
        }
        // Against another lane: for the sheet. Against its own: the lanes of the build view (D-149).
        return found(laner && (otherRole === mine ? this.foes.get(role) : this.lanes.get(role)));
      }
      case 'synergies':
        return found(
          subject === this.duo()?.championId && role === this.duoRole() && this.duos,
          subject === this.sheetId && role === this.myRole() && this.sheetSynergies,
          role !== null && subject === this.allyIn(role) && this.mates.get(role),
        );
      case 'builds': {
        const slot = subject === null ? undefined : this.builds.get(subject);
        return slot ? [slot] : [];
      }
      case 'itemStats':
        return subject === this.lockedId ? [this.items] : [];
      default:
        return [];
    }
  }
}

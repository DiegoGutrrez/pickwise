import { enemyChampion } from './champ-select';
import {
  ROLES,
  type ChampionId,
  type EnemyCell,
  type Role,
  type RoleRates,
  type SourceDataset,
} from './types';

/** Probabilities under this count as this (0.1%, M9), so one unusual role never makes a team impossible. */
export const ROLE_PROBABILITY_FLOOR = 0.001;

/** Manual role choices for enemy cells (D-025), by cell ID. They always win over the guess. */
export type RoleOverrides = Partial<Record<number, Role>>;

/** The guessed (or chosen) role of each enemy cell, by cell ID. */
export type RoleAssignment = Record<number, Role>;

/**
 * Guesses the role of each enemy (D-025, M9): the assignment of distinct roles that maximises
 * Σ log P(role | champion) over every permutation (at most 5! = 120), with a 0.1% floor.
 * - Overrides are fixed. When two cells are given the same role, the lower cell ID keeps it and the other
 *   is guessed (the champ select session should swap them instead, as the UI does).
 * - Empty cells (no lock and no hover) and champions without role data take the roles left over; they do
 *   not pull any role their way.
 * - Ties are broken deterministically: cells in ID order take roles in lane order (`ROLES`).
 */
export function guessEnemyRoles(
  enemies: readonly EnemyCell[],
  roleRates: readonly RoleRates[],
  overrides: RoleOverrides = {},
): RoleAssignment {
  const problem = setUp(enemies, roleRates, overrides);
  let best: { roles: Role[]; score: number } | null = null;
  for (const roles of permutations(problem.free.length, problem.roles)) {
    const score = scoreOf(problem, roles);
    if (best === null || score > best.score + 1e-12) best = { roles, score };
  }
  return assignment(problem, best?.roles ?? []);
}

/**
 * The chance that each enemy cell plays each role, over every valid assignment weighted by its likelihood
 * (Π P(role | champion), normalised). The champ select session uses it to decide what to prefetch (M10:
 * the matchups of every enemy with a support probability of 10% or more). Overridden cells are certain.
 */
export function enemyRoleOdds(
  enemies: readonly EnemyCell[],
  roleRates: readonly RoleRates[],
  overrides: RoleOverrides = {},
): Record<number, Record<Role, number>> {
  const problem = setUp(enemies, roleRates, overrides);
  const odds: Record<number, Record<Role, number>> = {};
  for (const cell of enemies) odds[cell.cellId] = zeroRates();
  for (const [cellId, role] of problem.fixed) (odds[cellId] as Record<Role, number>)[role] = 1;

  let total = 0;
  const weighted: { roles: Role[]; weight: number }[] = [];
  for (const roles of permutations(problem.free.length, problem.roles)) {
    const weight = Math.exp(scoreOf(problem, roles));
    weighted.push({ roles, weight });
    total += weight;
  }
  for (const { roles, weight } of weighted) {
    roles.forEach((role, index) => {
      const cellId = (problem.free[index] as FreeCell).cellId;
      (odds[cellId] as Record<Role, number>)[role] += weight / total;
    });
  }
  return odds;
}

/**
 * Merges role rates from several sources: for each champion, the mean of the shares of every source that
 * has it, normalised to add up to 1. Champions missing from every source are left out (they take the roles
 * left over in the guess).
 */
export function mergeRoleRates(datasets: readonly SourceDataset<RoleRates>[]): RoleRates[] {
  const sums = new Map<ChampionId, { rates: Record<Role, number>; sources: number }>();
  for (const dataset of datasets) {
    for (const row of dataset.rows) {
      const entry = sums.get(row.championId) ?? { rates: zeroRates(), sources: 0 };
      for (const role of ROLES) entry.rates[role] += Math.max(0, row.rates[role] ?? 0);
      entry.sources += 1;
      sums.set(row.championId, entry);
    }
  }
  const out: RoleRates[] = [];
  for (const [championId, { rates }] of sums) {
    const total = ROLES.reduce((sum, role) => sum + rates[role], 0);
    if (total <= 0) continue;
    const normalised = zeroRates();
    for (const role of ROLES) normalised[role] = rates[role] / total;
    out.push({ championId, rates: normalised });
  }
  return out.sort((a, b) => a.championId - b.championId);
}

interface FreeCell {
  cellId: number;
  /** log P(role | champion) for each role, or null when the cell gives no information. */
  logP: Record<Role, number> | null;
}

interface Problem {
  fixed: [number, Role][];
  free: FreeCell[];
  /** The roles not taken by an override, in lane order. */
  roles: Role[];
}

function setUp(
  enemies: readonly EnemyCell[],
  roleRates: readonly RoleRates[],
  overrides: RoleOverrides,
): Problem {
  const rates = new Map(roleRates.map((row) => [row.championId, row.rates]));
  const cells = [...enemies].sort((a, b) => a.cellId - b.cellId);
  const fixed: [number, Role][] = [];
  const taken = new Set<Role>();
  for (const cell of cells) {
    const role = overrides[cell.cellId];
    if (role !== undefined && !taken.has(role)) {
      fixed.push([cell.cellId, role]);
      taken.add(role);
    }
  }
  const fixedIds = new Set(fixed.map(([cellId]) => cellId));
  // Only five roles exist: any cell past them (not a real champ select) is left without a role.
  const free = cells
    .filter((cell) => !fixedIds.has(cell.cellId))
    .slice(0, ROLES.length - taken.size)
    .map((cell): FreeCell => {
      const championId = enemyChampion(cell);
      const championRates = championId === null ? undefined : rates.get(championId);
      return { cellId: cell.cellId, logP: championRates === undefined ? null : logRates(championRates) };
    });
  return { fixed, free, roles: ROLES.filter((role) => !taken.has(role)) };
}

function logRates(rates: Record<Role, number>): Record<Role, number> {
  const out = zeroRates();
  for (const role of ROLES) out[role] = Math.log(Math.max(ROLE_PROBABILITY_FLOOR, rates[role] ?? 0));
  return out;
}

function scoreOf(problem: Problem, roles: Role[]): number {
  let score = 0;
  roles.forEach((role, index) => {
    const logP = (problem.free[index] as FreeCell).logP;
    if (logP !== null) score += logP[role];
  });
  return score;
}

function assignment(problem: Problem, roles: Role[]): RoleAssignment {
  const out: RoleAssignment = {};
  for (const [cellId, role] of problem.fixed) out[cellId] = role;
  roles.forEach((role, index) => {
    out[(problem.free[index] as FreeCell).cellId] = role;
  });
  return out;
}

/** Every ordered choice of `k` distinct roles from `roles`, in lexicographic order of `roles`. */
function* permutations(k: number, roles: readonly Role[]): Generator<Role[]> {
  if (k === 0) {
    yield [];
    return;
  }
  for (let i = 0; i < roles.length; i++) {
    const rest = [...roles.slice(0, i), ...roles.slice(i + 1)];
    for (const tail of permutations(k - 1, rest)) yield [roles[i] as Role, ...tail];
  }
}

function zeroRates(): Record<Role, number> {
  return { TOP: 0, JUNGLE: 0, MIDDLE: 0, BOTTOM: 0, UTILITY: 0 };
}

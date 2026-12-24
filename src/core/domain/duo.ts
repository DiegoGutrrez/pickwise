import { myCell } from './champ-select';
import type { ChampSelectCell, ChampSelectState, DuoChoices, Role } from './types';

/** The role the client gave me; support when it gives none. */
export function roleOfMine(state: ChampSelectState | null): Role {
  return (state && myCell(state)?.assignedRole) ?? 'UTILITY';
}

/** Who can be my duo in each role (D-117). The bot lane has no choice. */
export const DUO_OPTIONS: Readonly<Record<Role, readonly Role[]>> = {
  TOP: ['JUNGLE', 'MIDDLE'],
  JUNGLE: ['TOP', 'MIDDLE'],
  MIDDLE: ['TOP', 'JUNGLE'],
  BOTTOM: ['UTILITY'],
  UTILITY: ['BOTTOM'],
};

export function duoRole(role: Role, choices: DuoChoices): Role {
  if (role === 'UTILITY') return 'BOTTOM';
  if (role === 'BOTTOM') return 'UTILITY';
  return choices[role];
}

/** The ally in my duo's role; undefined when the client gives nobody that role. */
export function duoCell(state: ChampSelectState, role: Role): ChampSelectCell | undefined {
  return state.myTeam.find((cell) => cell.cellId !== state.myCellId && cell.assignedRole === role);
}

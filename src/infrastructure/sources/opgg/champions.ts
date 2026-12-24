import type { ChampionId, ChampionInfo, Role } from '../../../core/domain/types';

/**
 * OP.GG names champions by display name ("Kai'Sa", "Nunu & Willump"), not by ID, in the compact text, and
 * wants an upper-case argument with underscores in the tool calls. This maps between the two and the
 * numeric IDs of the app (D-032), using the champion list the static data port already has.
 */
export interface ChampionDirectory {
  /** The champion with this OP.GG display name, or undefined for a name we do not know (a new champion). */
  idOf(opggName: string): ChampionId | undefined;
  /** The tool argument for a champion: "NAUTILUS", "JARVAN_IV", "NUNU_WILLUMP", "KSANTE". */
  argumentOf(id: ChampionId): string | undefined;
}

export function createChampionDirectory(champions: readonly ChampionInfo[]): ChampionDirectory {
  const byName = new Map<string, ChampionId>();
  const names = new Map<ChampionId, string>();
  for (const champion of champions) {
    byName.set(normalizeName(champion.name), champion.id);
    // The Data Dragon key too ("MonkeyKing" for Wukong): a fallback, never over a real display name.
    if (!byName.has(normalizeName(champion.key))) byName.set(normalizeName(champion.key), champion.id);
    names.set(champion.id, champion.name);
  }
  return {
    idOf: (opggName) => byName.get(normalizeName(opggName)),
    argumentOf: (id) => {
      const name = names.get(id);
      return name === undefined ? undefined : toolArgument(name);
    },
  };
}

/** Lower case letters and digits only: "Kai'Sa" and "KaiSa" and "kai sa" are the same champion. */
export function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * "Jarvan IV" → "JARVAN_IV", "K'Sante" → "KSANTE", "Nunu & Willump" → "NUNU_WILLUMP", "Dr. Mundo" →
 * "DR_MUNDO": apostrophes and periods vanish, every other run of symbols becomes one underscore (checked
 * against the live server, 2026-12-21).
 */
export function toolArgument(displayName: string): string {
  return displayName
    .toUpperCase()
    .replace(/['’.]/g, '')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** The position names of OP.GG's tool arguments. */
export const POSITION_ARGUMENT: Record<Role, string> = {
  TOP: 'top',
  JUNGLE: 'jungle',
  MIDDLE: 'mid',
  BOTTOM: 'adc',
  UTILITY: 'support',
};

/** The position names in OP.GG's answers (`SUPPORT`, `ADC`, `MID`…), any case. */
export function roleFromPosition(position: string): Role | undefined {
  switch (position.toUpperCase()) {
    case 'TOP':
      return 'TOP';
    case 'JUNGLE':
      return 'JUNGLE';
    case 'MID':
    case 'MIDDLE':
      return 'MIDDLE';
    case 'ADC':
    case 'BOTTOM':
      return 'BOTTOM';
    case 'SUPPORT':
    case 'UTILITY':
      return 'UTILITY';
    default:
      return undefined;
  }
}

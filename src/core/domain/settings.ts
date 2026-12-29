import { INTERFACE_SIZES, type InterfaceSize, type Settings, type SettingsPatch } from './types';

/**
 * The default settings. Values marked 🧪 in architecture.md section 9 are starting points, tuned in WP-15.
 *
 * Written in WP-01 because the window needs the interface size (D-056) from day one; WP-07 owns this file
 * from now on, together with the rest of `core/domain`.
 */
export function defaultSettings(): Settings {
  return {
    filters: { tier: 'fromRank', region: 'WORLD', patch: null }, // D-003, D-041
    seen: { patch: null },
    duos: { TOP: 'JUNGLE', JUNGLE: 'MIDDLE', MIDDLE: 'JUNGLE' }, // D-117
    sources: {
      combine: true, // D-029
      order: ['blitz', 'lolalytics', 'opgg'], // D-020
      enabled: { blitz: true, lolalytics: true, opgg: true },
    },
    thresholds: { hotBaseWr: 52, counterDelta: 2, minSharePct: 0.5 }, // D-028, D-088
    display: { badgeStyle: 'words', rowsPerList: 10, counterSort: 'winRate', showHidden: false }, // D-039, D-040, D-019
    personal: { comfortPicks: true },
    experimental: { twoVsTwo: false, importOnLockIn: false }, // D-016
    build: { flashKey: 'F' },
    sounds: { objectives: false, volume: 50 }, // D-157, D-160
    window: { interfaceSize: 100, placement: null }, // D-056
    language: 'en', // D-032
    client: { lockfilePath: null },
  };
}

/** Whether patch `a` is newer than `b`, comparing the numbers: 16.10 is newer than 16.9. */
export function isNewerPatch(a: string, b: string): boolean {
  const [aMajor = 0, aMinor = 0] = a.split('.').map(Number);
  const [bMajor = 0, bMinor = 0] = b.split('.').map(Number);
  return aMajor !== bMajor ? aMajor > bMajor : aMinor > bMinor;
}

/** Applies a settings change: each section is merged one level deep, arrays and records are replaced. */
export function applySettingsPatch(settings: Settings, patch: SettingsPatch): Settings {
  const next: Record<string, unknown> = { ...settings };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const current = (settings as unknown as Record<string, unknown>)[key];
    next[key] =
      isPlainObject(current) && isPlainObject(value) ? { ...current, ...stripUndefined(value) } : value;
  }
  return next as unknown as Settings;
}

/** The next interface size for a zoom step (D-056): one step up or down the fixed list, or back to 100%. */
export function stepInterfaceSize(current: InterfaceSize, step: 'in' | 'out' | 'reset'): InterfaceSize {
  if (step === 'reset') return 100;
  const index = INTERFACE_SIZES.indexOf(current);
  const nextIndex = step === 'in' ? Math.min(INTERFACE_SIZES.length - 1, index + 1) : Math.max(0, index - 1);
  return INTERFACE_SIZES[nextIndex] ?? 100;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripUndefined(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined));
}

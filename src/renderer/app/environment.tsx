import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { IntentName, IntentPayload, PickwiseBridge } from '../../shared/contract';
import type { AppState, Tier, StaticBundle } from '../../shared/contract';

/**
 * What the views need from outside React, behind one context so every piece can be swapped:
 * the bridge (intents go to main), the static bundle (names and icons by ID), the URLs of assets the
 * bundle does not carry, and the clock.
 */
export interface AssetUrls {
  /** League's ranked mini crest for a tier filter (ui-window.md, shell). */
  crest: (tier: Tier) => string;
  /** The idle view: the crest and the emblem of a ranked tier, and the game art of its stats. */
  rankCrest: (tier: RankName) => string;
  emblem: (tier: RankName) => string;
  statIcon: (name: StatIconName) => string;
}

/** A ranked tier as the contract names it: "DIAMOND". */
export type RankName = NonNullable<AppState['idle']>['chart'][number]['tier'];
export type StatIconName =
  | 'objDragon'
  | 'objBaron'
  | 'objHerald'
  | 'objGrubs'
  | 'objTower'
  | 'vision'
  | 'control'
  | 'cleared'
  | 'kp'
  | 'deaths'
  | 'gold'
  | 'damage'
  | 'cs'
  | 'dragon'
  | 'herald'
  | 'turret';

export interface RendererEnv {
  bridge: PickwiseBridge;
  bundle: StaticBundle | null;
  assets: AssetUrls;
  now: () => number;
}

const CREST_NAME: Record<Tier, string> = {
  ALL: 'unranked',
  BRONZE: 'bronze',
  SILVER: 'silver',
  GOLD: 'gold',
  PLATINUM_PLUS: 'platinum',
  EMERALD_PLUS: 'emerald',
  DIAMOND_PLUS: 'diamond',
  MASTER_PLUS: 'master',
};

/**
 * 🧪 Proposed for WP-04: the asset protocol serves the crests too (CommunityDragon `ranked-mini-crests`),
 * so the strict CSP (M12) needs no remote image source.
 */
export const appAssets: AssetUrls = {
  crest: (tier) => `pickwise-asset://crest/${CREST_NAME[tier]}`,
  rankCrest: (tier) => `pickwise-asset://crest/${tier.toLowerCase()}`,
  emblem: (tier) => `pickwise-asset://emblem/${tier.toLowerCase()}`,
  statIcon: (name) => `pickwise-asset://stat/${name}`,
};

export const crestName = (tier: Tier): string => CREST_NAME[tier];

const EnvContext = createContext<RendererEnv | null>(null);

export function EnvProvider({ env, children }: { env: RendererEnv; children: ReactNode }) {
  return <EnvContext.Provider value={env}>{children}</EnvContext.Provider>;
}

export function useEnv(): RendererEnv {
  const env = useContext(EnvContext);
  if (!env) throw new Error('useEnv outside EnvProvider');
  return env;
}

/** Sends an intent; failures are logged, never thrown into React (main validates and logs them too). */
export function useIntent() {
  const { bridge } = useEnv();
  return useMemo(
    () =>
      <K extends IntentName>(name: K, payload: IntentPayload<K>): void => {
        bridge.invoke(name, payload).catch((error: unknown) => {
          console.warn(`Intent ${name} failed`, error);
        });
      },
    [bridge],
  );
}

export interface GameData {
  championName: (id: number) => string;
  championIcon: (id: number) => string | null;
  itemName: (id: number) => string;
  itemIcon: (id: number) => string | null;
  runeName: (id: number) => string;
  runeIcon: (id: number) => string | null;
  spellName: (id: number) => string;
  spellIcon: (id: number) => string | null;
  bundle: StaticBundle | null;
}

/** Name and icon lookups over the static bundle; unknown IDs fall back to `#id` and no icon. */
export function useGameData(): GameData {
  const { bundle } = useEnv();
  return useMemo(() => {
    const index = <T extends { id: number; name: string; icon: string }>(list: T[] | undefined) =>
      new Map((list ?? []).map((entry) => [entry.id, entry]));
    const champions = index(bundle?.champions);
    const items = index(bundle?.items);
    const runes = index(bundle?.runes);
    const spells = index(bundle?.spells);
    const name = (map: Map<number, { name: string }>) => (id: number) => map.get(id)?.name ?? `#${id}`;
    const icon = (map: Map<number, { icon: string }>) => (id: number) => map.get(id)?.icon ?? null;
    return {
      championName: name(champions),
      championIcon: icon(champions),
      itemName: name(items),
      itemIcon: icon(items),
      runeName: name(runes),
      runeIcon: icon(runes),
      spellName: name(spells),
      spellIcon: icon(spells),
      bundle,
    };
  }, [bundle]);
}

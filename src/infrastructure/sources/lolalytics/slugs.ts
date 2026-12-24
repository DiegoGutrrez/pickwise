import type { StaticDataPort } from '../../../core/application/ports';
import type { ChampionId, ChampionInfo } from '../../../core/domain/types';

/**
 * lolalytics addresses champions by a lowercase slug (`c=nautilus`), not by ID. A resolver turns the ID the
 * ports use into that slug; it may be asynchronous because the names come from the static data.
 */
export type ChampionSlugResolver = (
  championId: ChampionId,
) => string | undefined | Promise<string | undefined>;

/** Data Dragon keys that lolalytics spells differently (the rest is the key in lowercase). */
const SLUG_OVERRIDES: Record<string, string> = { monkeyking: 'wukong' };

/** The slug of a champion: its Data Dragon key in lowercase (`Kaisa` → `kaisa`, `MonkeyKing` → `wukong`). */
export function lolalyticsSlug(champion: Pick<ChampionInfo, 'key'>): string {
  const key = champion.key.toLowerCase();
  return SLUG_OVERRIDES[key] ?? key;
}

/** A resolver over a fixed list of champions. */
export function slugResolverFor(
  champions: readonly Pick<ChampionInfo, 'id' | 'key'>[],
): ChampionSlugResolver {
  const slugs = new Map(champions.map((champion) => [champion.id, lolalyticsSlug(champion)]));
  return (championId) => slugs.get(championId);
}

/** A resolver that reads the champion list from the static data once (and again after a failure). */
export function slugResolverFromStaticData(
  staticData: StaticDataPort,
  locale = 'en_US',
): ChampionSlugResolver {
  let resolver: Promise<ChampionSlugResolver> | null = null;
  return async (championId) => {
    resolver ??= staticData.champions(locale).then(slugResolverFor);
    try {
      return await (
        await resolver
      )(championId);
    } catch (error) {
      resolver = null;
      throw error;
    }
  };
}

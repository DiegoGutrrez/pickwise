/*
 * The boots of the bot laners (D-148). Their quest moves the boots to a slot of their own, which the Live
 * Client Data API does not give: from then on they look barefoot, and a pair bought later never shows.
 */
import { buildItems } from './focus';
import { finishedBoots } from './in-game';
import { isLegendary } from './item-order';
import type { LiveGame, LivePlayer } from './live';
import type { BuildVariant, ItemId, ItemInfo } from './types';

type Items = ReadonlyMap<ItemId, ItemInfo>;

/** Per player, the last pair seen and since when. */
export type SeenBoots = Map<string, { itemId: ItemId; sinceS: number }>;

/** 🧪 A pair gone sooner than this, in game seconds, was undone in the shop. */
const UNDO_S = 30;
/** 🧪 With this many finished items and no finished boots in sight, I have them where they do not show. */
const ITEMS_WITH_BOOTS = 3;

/**
 * The reading with the boots it hides. `seen` is kept between the readings of a game. `build` is the one I
 * follow: its boots stand for mine when I got them out of sight.
 */
export function withHiddenBoots(
  game: LiveGame,
  seen: SeenBoots,
  build: BuildVariant | null,
  items: Items,
): LiveGame {
  const isBoots = (id: ItemId) => items.get(id)?.tags.includes('Boots') ?? false;
  const hidden = (player: LivePlayer): ItemId | null => {
    const key = `${player.team}|${player.championKey}`;
    const shown = player.items.find(({ itemId }) => isBoots(itemId))?.itemId;
    const last = seen.get(key);
    if (shown !== undefined) {
      if (last?.itemId !== shown) seen.set(key, { itemId: shown, sinceS: game.gameTimeS });
      return null;
    }
    if (last && game.gameTimeS - last.sinceS < UNDO_S) seen.delete(key);
    const kept = seen.get(key)?.itemId ?? null;
    if (!player.isMe || (kept !== null && finishedBoots(new Set([kept]), items) !== null)) return kept;
    const finished = player.items.filter(({ itemId }) => isLegendary(itemId, items)).length;
    const own = build && finished >= ITEMS_WITH_BOOTS ? buildItems(build).find(isBoots) : undefined;
    return own ?? kept;
  };
  return {
    ...game,
    players: game.players.map((player) => {
      const boots = player.role === 'BOTTOM' ? hidden(player) : null;
      return boots === null ? player : { ...player, items: [...player.items, { itemId: boots, count: 1 }] };
    }),
  };
}

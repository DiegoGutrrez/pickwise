/*
 * What the Live Client Data API shows of the game being played (D-050: only what the client shows). No
 * names or Riot IDs: the adapter resolves them and drops them.
 */
import type { ItemId, Role } from './types';

export type LiveTeam = 'ORDER' | 'CHAOS';

export interface LiveItem {
  itemId: ItemId;
  count: number;
}

export interface LivePlayer {
  /** Data Dragon's champion key ("Nami"); the case may differ. */
  championKey: string;
  team: LiveTeam;
  /** null when the mode has no positions. */
  role: Role | null;
  isMe: boolean;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Minions and monsters; missing when the reading does not give them. */
  creepScore?: number;
  items: LiveItem[];
  /** Seconds left until respawn; 0 while alive. */
  respawnS: number;
}

export type LiveEventKind = 'dragon' | 'elder' | 'baron' | 'herald' | 'grubs' | 'turret' | 'inhibitor';

/** The elements of the dragons, as the game names them, in lowercase. */
export const DRAGON_TYPES = ['fire', 'earth', 'water', 'air', 'hextech', 'chemtech'] as const;
export type DragonType = (typeof DRAGON_TYPES)[number];

export interface LiveEvent {
  kind: LiveEventKind;
  timeS: number;
  /** The team that took it; null when the client does not tell. */
  team: LiveTeam | null;
  /** Of a dragon that is not the Elder. */
  dragon?: DragonType;
}

export type AbilityLevels = Record<'Q' | 'W' | 'E' | 'R', number>;

export interface LiveGame {
  /** The game's name for the mode, such as "CLASSIC"; missing when the reading does not give it. */
  mode?: string;
  gameTimeS: number;
  players: LivePlayer[];
  /** Mine; the client gives nobody else's. */
  abilityLevels: AbilityLevels;
  events: LiveEvent[];
}

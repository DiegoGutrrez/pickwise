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
  items: LiveItem[];
  /** Seconds left until respawn; 0 while alive. */
  respawnS: number;
}

export type LiveEventKind = 'dragon' | 'elder' | 'baron' | 'herald' | 'grubs' | 'turret' | 'inhibitor';

export interface LiveEvent {
  kind: LiveEventKind;
  timeS: number;
  /** The team that took it; null when the client does not tell. */
  team: LiveTeam | null;
}

export type AbilityLevels = Record<'Q' | 'W' | 'E' | 'R', number>;

export interface LiveGame {
  gameTimeS: number;
  players: LivePlayer[];
  /** Mine; the client gives nobody else's. */
  abilityLevels: AbilityLevels;
  events: LiveEvent[];
}

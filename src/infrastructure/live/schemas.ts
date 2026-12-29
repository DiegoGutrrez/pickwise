/*
 * The parts of `/liveclientdata/allgamedata` Pickwise reads. The rest is dropped (D-053).
 */
import { z } from 'zod';

const abilitySchema = z.object({ abilityLevel: z.number().int().nonnegative().catch(0) });

const playerSchema = z.object({
  rawChampionName: z.string(),
  team: z.enum(['ORDER', 'CHAOS']),
  position: z.string().catch(''),
  level: z.number(),
  scores: z.object({
    kills: z.number(),
    deaths: z.number(),
    assists: z.number(),
    creepScore: z.number().optional(),
  }),
  items: z.array(z.object({ itemID: z.number().int(), count: z.number().int().catch(1) })),
  respawnTimer: z.number().catch(0),
  riotId: z.string().optional(),
  riotIdGameName: z.string().optional(),
  summonerName: z.string().optional(),
});

const eventSchema = z.object({
  EventName: z.string(),
  EventTime: z.number(),
  KillerName: z.string().optional(),
  DragonType: z.string().optional(),
  TurretKilled: z.string().optional(),
  InhibKilled: z.string().optional(),
});

export const allGameDataSchema = z.object({
  activePlayer: z.object({
    riotId: z.string().optional(),
    summonerName: z.string().optional(),
    abilities: z.object({ Q: abilitySchema, W: abilitySchema, E: abilitySchema, R: abilitySchema }),
  }),
  allPlayers: z.array(playerSchema).min(1),
  events: z.object({ Events: z.array(eventSchema) }),
  gameData: z.object({
    gameTime: z.number().nonnegative(),
    gameMode: z.string().optional().catch(undefined),
  }),
});
export type AllGameData = z.output<typeof allGameDataSchema>;

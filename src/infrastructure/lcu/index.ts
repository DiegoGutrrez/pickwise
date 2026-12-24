import type {
  Clock,
  LeagueClientPort,
  Logger,
  MatchHistoryPort,
  PlayerProfilePort,
  RunePagesPort,
  SummonerSpellsPort,
} from '../../core/application/ports';
import { findCredentials } from './credentials';
import { LcuGateway } from './gateway';
import { LcuLeagueClient } from './league-client';
import { nodeSetTimer, nodeRequester, openNodeSocket } from './node';
import { LcuMatchHistory, LcuPlayerProfile } from './personal';
import { LcuRunePages, LcuSummonerSpells } from './writers';

export { LcuNotConnectedError, LcuRequestError, LcuFormatError } from './errors';

/** Every League client port, behind one object. */
export interface LeagueClientAdapters {
  client: LeagueClientPort;
  profile: PlayerProfilePort;
  history: MatchHistoryPort;
  runePages: RunePagesPort;
  summonerSpells: SummonerSpellsPort;
  /** Starts connecting. */
  start(): void;
  stop(): void;
}

export interface LeagueClientOptions {
  logger: Logger;
  clock: Clock;
  /** `settings.client.lockfilePath`; null for the default location. */
  lockfilePath: string | null;
}

/** The composition root's one call (WP-10). */
export function createLeagueClientAdapters(options: LeagueClientOptions): LeagueClientAdapters {
  const { logger, clock } = options;

  const gateway = new LcuGateway(nodeRequester);
  const client = new LcuLeagueClient({
    gateway,
    clock,
    logger,
    findCredentials: () => findCredentials(options.lockfilePath),
    openSocket: openNodeSocket,
    setTimer: nodeSetTimer,
  });
  const profile = new LcuPlayerProfile(gateway);
  return {
    client,
    profile,
    history: new LcuMatchHistory(gateway, profile),
    runePages: new LcuRunePages(gateway),
    summonerSpells: new LcuSummonerSpells(gateway),
    start: () => {
      client.start();
    },
    stop: () => {
      client.stop();
    },
  };
}

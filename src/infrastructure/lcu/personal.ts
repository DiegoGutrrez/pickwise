import type { MatchHistoryPort, PlayerProfilePort } from '../../core/application/ports';
import type { GameDetail, GameId, GameSummary, Mastery, Me, Ranks } from '../../core/domain/types';
import type { LcuGateway } from './gateway';
import { mapGameDetail, mapMastery, mapMatchHistory, mapMe, mapRanks } from './mapping';

/** The three `/lol-ranked`, `/lol-summoner` and `/lol-champion-mastery` reads (M8 builds on them). */
export class LcuPlayerProfile implements PlayerProfilePort {
  constructor(private readonly gateway: LcuGateway) {}

  async getMe(): Promise<Me> {
    return mapMe(await this.gateway.get('/lol-summoner/v1/current-summoner'));
  }

  async getRanks(): Promise<Ranks> {
    return mapRanks(await this.gateway.get('/lol-ranked/v1/current-ranked-stats'));
  }

  async getMastery(): Promise<Mastery[]> {
    return mapMastery(await this.gateway.get('/lol-champion-mastery/v1/local-player/champion-mastery'));
  }
}

/** The client keeps only the last 20 games, whatever the range asked (phase 1); Pickwise stores them itself (D-024). */
export class LcuMatchHistory implements MatchHistoryPort {
  constructor(
    private readonly gateway: LcuGateway,
    private readonly profile: PlayerProfilePort,
  ) {}

  async listRecent(): Promise<GameSummary[]> {
    return mapMatchHistory(
      await this.gateway.get(
        '/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=19',
      ),
    );
  }

  async getGame(id: GameId): Promise<GameDetail> {
    const [{ puuid }, raw] = await Promise.all([
      this.profile.getMe(),
      this.gateway.get(`/lol-match-history/v1/games/${String(id)}`),
    ]);
    return mapGameDetail(raw, puuid);
  }
}

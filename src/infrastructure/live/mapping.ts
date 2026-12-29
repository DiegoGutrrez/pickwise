/*
 * The live data as domain types. Names and Riot IDs are only used here, to tell which player is me and
 * which team took an objective, and never leave (D-050, D-053).
 */
import { DRAGON_TYPES, type LiveEvent, type LiveGame, type LiveTeam } from '../../core/domain/live';
import { ROLES, type Role } from '../../core/domain/types';
import type { AllGameData } from './schemas';

/** "game_character_displayname_Olaf" or "Character_Seraphine_Name" to the Data Dragon key. */
export function championKey(raw: string): string {
  return /^game_character_displayname_(.+)$/.exec(raw)?.[1] ?? /^Character_(.+)_Name$/.exec(raw)?.[1] ?? raw;
}

/** `champions`: the champion key of each player, when it is not to be read from this snapshot alone (D-142). */
export function mapLiveGame(
  data: AllGameData,
  champions = data.allPlayers.map((player) => championKey(player.rawChampionName)),
): LiveGame {
  const me = data.activePlayer;
  const teamByName = new Map<string, LiveTeam>();
  for (const player of data.allPlayers) {
    for (const name of [player.riotIdGameName, player.summonerName, player.riotId]) {
      if (name) teamByName.set(name, player.team);
    }
  }
  const mode = data.gameData.gameMode;
  return {
    ...(mode === undefined ? {} : { mode }),
    gameTimeS: data.gameData.gameTime,
    players: data.allPlayers.map((player, index) => ({
      championKey: champions[index] ?? championKey(player.rawChampionName),
      team: player.team,
      role: ROLES.find((role: Role) => role === player.position) ?? null,
      isMe: me.riotId
        ? player.riotId === me.riotId
        : Boolean(me.summonerName) && player.summonerName === me.summonerName,
      level: player.level,
      kills: player.scores.kills,
      deaths: player.scores.deaths,
      assists: player.scores.assists,
      ...(player.scores.creepScore === undefined ? {} : { creepScore: player.scores.creepScore }),
      items: player.items.map(({ itemID, count }) => ({ itemId: itemID, count })),
      respawnS: Math.max(0, player.respawnTimer),
    })),
    abilityLevels: {
      Q: me.abilities.Q.abilityLevel,
      W: me.abilities.W.abilityLevel,
      E: me.abilities.E.abilityLevel,
      R: me.abilities.R.abilityLevel,
    },
    events: data.events.Events.flatMap((event) => mapEvent(event, teamByName)),
  };
}

function mapEvent(
  event: AllGameData['events']['Events'][number],
  teamByName: ReadonlyMap<string, LiveTeam>,
): LiveEvent[] {
  const timeS = event.EventTime;
  const killer = event.KillerName ? (teamByName.get(event.KillerName) ?? null) : null;
  const of = (kind: LiveEvent['kind'], team: LiveTeam | null = killer): LiveEvent[] => [
    { kind, timeS, team },
  ];
  /** A building is named after the team that loses it: "Turret_TOrder_L2_P3_…" goes to CHAOS. */
  const against = (name: string | undefined): LiveTeam | null =>
    /_(TOrder|T1)_/.test(name ?? '') ? 'CHAOS' : /_(TChaos|T2)_/.test(name ?? '') ? 'ORDER' : killer;
  switch (event.EventName) {
    case 'DragonKill': {
      const type = event.DragonType?.toLowerCase();
      if (type === 'elder') return of('elder');
      const dragon = DRAGON_TYPES.find((known) => known === type);
      return of('dragon').map((e) => (dragon ? { ...e, dragon } : e));
    }
    case 'BaronKill':
      return of('baron');
    case 'HeraldKill':
      return of('herald');
    case 'HordeKill':
      return of('grubs');
    case 'TurretKilled':
      return of('turret', against(event.TurretKilled));
    case 'InhibKilled':
      return of('inhibitor', against(event.InhibKilled));
    default:
      return [];
  }
}

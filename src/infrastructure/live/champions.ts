/*
 * Who plays what, fixed for the whole game (D-142). The API names the champion a player looks like: a Neeko
 * in disguise comes as an ally or a minion, and a Viego as whoever he possesses.
 */
import { championKey } from './mapping';
import type { AllGameData } from './schemas';

type Player = AllGameData['allPlayers'][number];

/** Names only tell the players apart here (D-050). */
const identity = (player: Player) => {
  const name = player.riotId ?? player.summonerName ?? player.riotIdGameName;
  return name ? `${player.team}|${name}` : null;
};

/**
 * The champion key of each player, in order. A player keeps the first champion seen that nobody else in the
 * team has; until then, what the API says.
 */
export function championMemory(
  isChampion: (key: string) => boolean,
): (players: readonly Player[]) => string[] {
  const known = new Map<string, string>();
  return (players) => {
    const shown = players.map((player) => ({ player, key: championKey(player.rawChampionName) }));
    return shown.map(({ player, key }) => {
      const id = identity(player);
      if (id === null) return key;
      const twins = shown.filter((other) => other.player.team === player.team && other.key === key);
      if (!known.has(id) && twins.length === 1 && isChampion(key)) known.set(id, key);
      return known.get(id) ?? key;
    });
  };
}

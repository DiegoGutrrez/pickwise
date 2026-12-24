# Pickwise

A champion select assistant for League of Legends **supports**, shown on your second monitor.

Pickwise reads champ select from the League client and shows, at a glance:

- **Counters** against the enemy support.
- **Duos** that work with your ADC.
- **Best picks**: the overlap of the two, sorted by win rate.
- **In game**: what to buy next and why, based on the enemy team.

Everything is computed locally from aggregated public statistics. No AI is needed.

## Status

**Alpha.** It works from the lobby to the end of the game, but it has not been through many real games yet: expect mistakes, and changes between versions.

Made for support first. Champ select also works for the other positions. English only, Windows only.

## Install

Download `Pickwise-Setup-<version>.exe` from the [latest release](https://github.com/DiegoGutrrez/pickwise/releases/latest) and open it. You need Windows 10 or 11 (64-bit). The installer is not signed, so Windows may warn you first.

When there is a new version Pickwise tells you, and if you accept it downloads it from here, installs it and restarts. Never during champ select or a game.

## Build it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```
npm ci
npm run dist
```

The installer is left in `dist/`. `npm run dev` runs the app without installing it.

## Data

- Your rank, mastery and games come from the League client on your PC, and stay on it.
- Statistics come from Blitz, lolalytics and OP.GG, requested from your PC and kept in a local cache.
- Everything is stored in `%APPDATA%\pickwise`. Uninstalling the app leaves that folder.

## Stack

Electron, React and TypeScript.

## License

[MIT](LICENSE)

## Legal

Pickwise isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

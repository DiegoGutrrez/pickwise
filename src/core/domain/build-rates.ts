import type { BuildVariant, Counts, SourceId } from './types';

/*
 * The win rates of builds, brought down to earth (D-150). A source only counts a game for a build when its
 * items were finished, and those games are won more often: Braum support wins 51.7% of his games and 60.3%
 * of the ones Blitz gives a build to (they are 43% of them). So the figures of a build only say how it does
 * next to the others: every group of options is moved to be centred on what the champion really wins, and
 * its differences are cut, since part of them is the same effect (a build of expensive items is finished
 * in games already won).
 */

/** 🧪 How much of a difference between options is believed. No source tells how much of it is the bias. */
export const BELIEVED_DIFFERENCE = 0.5;
/** 🧪 With this many games, half of the rest is believed: a rune taken twice does not win 100%. */
export const HALF_TRUST_GAMES = 200;
/** What builds are inflated by, in points, for a champion whose win rate is unknown: measured on 2026-12-27. */
const USUAL_INFLATION: Readonly<Record<SourceId, number>> = { blitz: 5, lolalytics: 2.2, opgg: 0 };

const total = (options: readonly Counts[]): Counts =>
  options.reduce<Counts>((sum, o) => ({ games: sum.games + o.games, wins: sum.wins + o.wins }), {
    games: 0,
    wins: 0,
  });
const rate = ({ games, wins }: Counts): number => (100 * wins) / games;

/** The options of one choice, centred on `centre` (percent). `wins` stops being a whole number. */
function centred<T extends Counts>(
  options: readonly T[],
  centre: number,
  trust: (games: number) => number,
): T[] {
  const all = total(options);
  if (all.games === 0) return [...options];
  const average = rate(all);
  return options.map((option) => {
    if (option.games === 0) return option;
    const shown = centre + trust(option.games) * (rate(option) - average);
    return { ...option, wins: (option.games * Math.min(100, Math.max(0, shown))) / 100 };
  });
}

const bySample = (games: number) => (BELIEVED_DIFFERENCE * games) / (games + HALF_TRUST_GAMES);
/** Cores add up their orders later (`mergeCoreOrders`), so all are cut the same and their ranking stays. */
const theSame = () => BELIEVED_DIFFERENCE;

/**
 * A champion's builds with realistic win rates. `championWr`: what the champion wins in the role, in percent
 * and calibrated, as in the lists; null when unknown. Games and pick rates do not change.
 */
export function realisticBuilds(
  variants: readonly BuildVariant[],
  championWr: number | null,
): BuildVariant[] {
  const all = total(variants);
  const first = variants[0];
  if (!first || all.games === 0) return [...variants];
  const centre = championWr ?? rate(all) - USUAL_INFLATION[first.source];
  return centred(variants, centre, bySample).map((variant) => {
    if (variant.games === 0) return variant;
    const own = rate(variant);
    const group = <T extends Counts>(options: readonly T[]) => centred(options, own, bySample);
    const runeSlots = new Set(variant.runeOptions.map((option) => option.slot));
    const runes = new Map(
      [...runeSlots].flatMap((slot) => {
        const options = variant.runeOptions.filter((option) => option.slot === slot);
        const shown = group(options);
        return options.map((option, index) => [option, shown[index] ?? option] as const);
      }),
    );
    return {
      ...variant,
      runeOptions: variant.runeOptions.map((option) => runes.get(option) ?? option),
      spells: group(variant.spells),
      skillOrders: group(variant.skillOrders),
      startingItems: group(variant.startingItems),
      core: centred(variant.core, own, theSame),
      slots: variant.slots.map((slot) => ({ ...slot, options: group(slot.options) })),
      ...(variant.situational && { situational: group(variant.situational) }),
    };
  });
}

/** `realisticBuilds` that gives the same objects back while nothing changes: the views compare them. */
export function rememberedBuilds(): typeof realisticBuilds {
  let last: { variants: readonly BuildVariant[]; championWr: number | null; result: BuildVariant[] } | null =
    null;
  return (variants, championWr) => {
    if (last?.variants !== variants || last.championWr !== championWr) {
      last = { variants, championWr, result: realisticBuilds(variants, championWr) };
    }
    return last.result;
  };
}

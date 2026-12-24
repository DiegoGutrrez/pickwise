import { formatClock } from '../../lib/format';

/** A game time in seconds as 18:42. */
export const clock = (seconds: number) => formatClock(Math.max(0, Math.floor(seconds)) * 1000);

/** A gold difference as +1.5k, −2.7k or ±0. */
export const goldDifference = (value: number) =>
  Math.abs(value) < 50 ? '±0' : `${value < 0 ? '−' : '+'}${(Math.abs(value) / 1000).toFixed(1)}k`;

export const differenceTone = (value: number) => (Math.abs(value) < 50 ? 'even' : value > 0 ? 'up' : 'down');

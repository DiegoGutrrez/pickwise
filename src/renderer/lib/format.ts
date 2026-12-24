/**
 * Number formatting for the views (M13): `Intl` in the current locale, tabular figures come from CSS.
 * The minus sign is the real one (U+2212), as in the prototype.
 */
const MINUS = '\u2212';

const cache = new Map<string, Intl.NumberFormat>();
function nf(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = cache.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    cache.set(key, format);
  }
  return format;
}

/** 54.8 → "54.8" (one decimal, the % is drawn smaller by the caller). */
export const formatRate = (value: number, locale = 'en-US'): string =>
  nf(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

/** 4880 → "4,880". */
export const formatCount = (value: number, locale = 'en-US'): string =>
  nf(locale, { maximumFractionDigits: 0 }).format(value);

/** 12400 → "12.4K"-style compact count (the prototype's "12.4k"). */
export const formatCompact = (value: number, locale = 'en-US'): string =>
  nf(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value).replace('K', 'k');

/** 1.04 → "+1.0", −2 → "−2.0". */
export function formatSigned(value: number, locale = 'en-US'): string {
  const rounded = Math.round(value * 10) / 10;
  const body = formatRate(Math.abs(rounded), locale);
  return `${rounded < 0 ? MINUS : '+'}${body}`;
}

/** A 0–1 share as a whole percentage: 0.64 → "64". */
export const formatShare = (share: number, locale = 'en-US'): string =>
  nf(locale, { maximumFractionDigits: 0 }).format(Math.round(share * 100));

/**
 * Lists of names without the serial comma, as the approved prototype writes them: "Leona, Lee Sin and Ahri".
 * British English formats them that way; other languages use their own locale once they exist (D-032).
 */
const LIST_LOCALE = 'en-GB';
const listFormat = () => new Intl.ListFormat(LIST_LOCALE, { style: 'long', type: 'conjunction' });

export const formatList = (items: string[]): string => listFormat().format(items);

/** A list joined by commas only, for names in brackets: "(Aatrox, Lee Sin, Ashe)". */
export const formatCommaList = (items: string[]): string =>
  new Intl.ListFormat(LIST_LOCALE, { style: 'short', type: 'unit' }).format(items);

/** Milliseconds as m:ss. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Above 50% reads green, below red (ui-window.md, visual rules). */
export const tone = (winRate: number): 'up' | 'down' => (winRate >= 50 ? 'up' : 'down');

export type DataAge =
  | { kind: 'none' }
  | { kind: 'justNow' }
  | { kind: 'minutes'; count: number }
  | { kind: 'hours'; count: number }
  | { kind: 'days'; count: number };

/** How old the data is, for the header age label (D-047). */
export function dataAge(fetchedAt: string | null, now: number): DataAge {
  if (!fetchedAt) return { kind: 'none' };
  const minutes = Math.floor((now - Date.parse(fetchedAt)) / 60_000);
  if (!Number.isFinite(minutes)) return { kind: 'none' };
  if (minutes < 1) return { kind: 'justNow' };
  if (minutes < 60) return { kind: 'minutes', count: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return { kind: 'hours', count: hours };
  return { kind: 'days', count: Math.floor(hours / 24) };
}

/** Small formatting of the idle view. */
import type { TFunction } from 'i18next';
import { dataAge, formatCount } from '../../lib/format';
import type { RankName } from '../../app/environment';

/** "2 h ago", for a game or for the last time something was seen. */
export function when(t: TFunction, iso: string, now: number): string {
  const age = dataAge(iso, now);
  if (age.kind === 'none' || age.kind === 'justNow') return t('idle.when.now');
  return t(`idle.when.${age.kind}`, { count: age.count });
}

const MASTER_AND_ABOVE: readonly RankName[] = ['MASTER', 'GRANDMASTER', 'CHALLENGER'];

/** "Diamond 1"; no number from Master up. */
export function divisionName(t: TFunction, tier: RankName, division: string | null): string {
  const name = t(`idle.rank.${tier}`);
  if (!division || MASTER_AND_ABOVE.includes(tier)) return name;
  return `${name} ${String(['I', 'II', 'III', 'IV'].indexOf(division) + 1)}`;
}

/** "+21" or "−17", with the real minus sign. */
export const signed = (value: number): string =>
  `${value < 0 ? '\u2212' : '+'}${formatCount(Math.abs(value))}`;

const QUEUES = ['400', '420', '430', '440', '450', '480', '490'] as const;

export const queueName = (t: TFunction, queueId: number | null): string =>
  t(`idle.queue.${QUEUES.find((known) => known === String(queueId)) ?? 'other'}`);

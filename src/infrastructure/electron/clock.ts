import type { Clock } from '../../core/application/ports';

export const systemClock: Clock = { now: () => new Date() };

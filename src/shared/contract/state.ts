import { z } from 'zod';
import {
  clientStatusSchema,
  healthStatusSchema,
  isoDateTimeSchema,
  phaseSchema,
  regionSchema,
  settingsSchema,
  sourceIdSchema,
  tierSchema,
} from './schemas';
import { idleViewSchema } from './idle';
import { inGameViewSchema } from './in-game';
import {
  buildViewSchema,
  champSelectViewSchema,
  displayViewSchema,
  noteViewSchema,
  personalListsViewSchema,
  sourceDetailViewSchema,
  thresholdCountsViewSchema,
} from './view-models';

/** The filters the lists use now, and Pickwise's defaults: my rank, Global (a filter off its default is tinted). */
export const activeFiltersSchema = z.strictObject({
  tier: tierSchema,
  region: regionSchema,
  /** "16.24"-style; null until the current patch is known. */
  patch: z.string().nullable(),
  defaults: z.strictObject({ tier: tierSchema, region: regionSchema }),
});

/** One source, as the header, the idle data column and the settings show it (D-022, D-031). */
export const sourceHealthSchema = z.strictObject({
  source: sourceIdSchema,
  enabled: z.boolean(),
  /** combined: merged into the lists; fallback: used only when nothing else answers; standby: unused now. */
  role: z.enum(['combined', 'fallback', 'standby']),
  /** Which of the filters in use the source has no data for, or null (D-107). */
  lacks: z.enum(['rank', 'region', 'patch']).nullable(),
  /** null until the first check. */
  status: healthStatusSchema.nullable(),
  lastSuccessAt: isoDateTimeSchema.nullable(),
  games: z.int().nonnegative().nullable(),
});

export const dataHealthSchema = z.strictObject({
  sources: z.array(sourceHealthSchema),
  /** The oldest data the lists use; null when there is none. */
  oldestFetchedAt: isoDateTimeSchema.nullable(),
  /** 24 hours without a successful update (D-047). */
  stale: z.boolean(),
  refreshing: z.boolean(),
});

/**
 * Everything the renderer draws, published whole by main (architecture.md section 5).
 *
 * The optional fields are the ones main does not know from the first moment: the views show nothing, or
 * placeholders, until they arrive.
 */
export const appStateSchema = z.strictObject({
  phase: phaseSchema,
  client: z.strictObject({ status: clientStatusSchema }),
  filters: activeFiltersSchema,
  data: dataHealthSchema,
  settings: settingsSchema,
  /** null or absent outside champ select. */
  champSelect: champSelectViewSchema.nullable().optional(),
  /** null or absent until I lock a champion. */
  build: buildViewSchema.nullable().optional(),
  /** The patches the patch filter offers, newest (current) first. */
  availablePatches: z.array(z.string()).optional(),
  /** The new patch the patch filter was switched to, until the notice is closed (D-096). */
  patchNotice: z.string().nullable().optional(),
  /** A newer version of Pickwise to tell the user about; never in champ select or in a game (D-136). */
  update: z
    .strictObject({
      version: z.string(),
      step: z.enum(['available', 'downloading', 'ready', 'failed']),
      percent: z.int().min(0).max(100),
    })
    .nullable()
    .optional(),
  /** For the settings, at any moment: how the last look for a version went, and the one found (D-147). */
  updateCheck: z
    .strictObject({
      status: z.enum(['checking', 'done', 'failed']).nullable(),
      found: z.string().nullable(),
    })
    .optional(),
  sourceDetails: z.partialRecord(sourceIdSchema, sourceDetailViewSchema).optional(),
  personalLists: personalListsViewSchema.optional(),
  notes: z.array(noteViewSchema).optional(),
  thresholdCounts: thresholdCountsViewSchema.optional(),
  /** The connected monitors; the settings offer them when there is more than one (D-094). */
  displays: z.array(displayViewSchema).optional(),
  appVersion: z.string().optional(),
  /** The idle view; null or absent during champ select. */
  idle: idleViewSchema.nullable().optional(),
  /** The in-game view; null or absent outside a game. */
  inGame: inGameViewSchema.nullable().optional(),
});

export type AppState = z.infer<typeof appStateSchema>;
export type ActiveFilters = z.infer<typeof activeFiltersSchema>;
export type SourceHealthDto = z.infer<typeof sourceHealthSchema>;
export type DataHealth = z.infer<typeof dataHealthSchema>;

import { z } from 'zod';
import { idleModeSchema, idleRoleSchema } from './idle';
import {
  blindSortSchema,
  championIdSchema,
  championListSchema,
  itemIdSchema,
  counterSortSchema,
  regionSchema,
  roleSchema,
  runeSelectionSchema,
  settingsPatchSchema,
  spellIdSchema,
  tierSchema,
} from './schemas';
import { staticBundleSchema } from './static-bundle';

/**
 * The only pages `openExternal` can open, in the user's browser (D-094). The renderer sends a key, never an
 * address.
 */
export const EXTERNAL_LINKS = {
  sourceCode: 'https://github.com/DiegoGutrrez/pickwise',
} as const;
export type ExternalLink = keyof typeof EXTERNAL_LINKS;

const noPayload = z.strictObject({});
const noResult = z.void();

const variantRef = {
  championId: championIdSchema,
  /** `BuildVariant.key` from the source. */
  variantKey: z.string().min(1).max(200),
};

/**
 * The intents the renderer can send (architecture.md M12), with the schema main validates each payload
 * against and the schema of its result. Every intent is an `invoke` and returns a promise.
 */
export const INTENTS = {
  /** Change any settings section (settings view, rows per list, interface size…). */
  updateSettings: { payload: settingsPatchSchema, result: noResult },
  /** Change the filters from the header chips (D-003, D-011). They are saved in the settings. */
  setFilters: {
    payload: z.strictObject({
      tier: z.union([z.literal('fromRank'), tierSchema]).optional(),
      region: regionSchema.optional(),
      /** null goes back to the current patch. */
      patch: z
        .string()
        .regex(/^\d+\.\d+$/)
        .nullable()
        .optional(),
    }),
    result: noResult,
  },
  /** Close the notice about a new patch (D-096). */
  dismissPatchNotice: { payload: noPayload, result: noResult },
  /** Look for a new version of Pickwise now (D-147). */
  checkForUpdates: { payload: noPayload, result: noResult },
  /** Download the new version of Pickwise and restart into it (D-136). */
  installUpdate: { payload: noPayload, result: noResult },
  /** Close the notice about that version. */
  dismissUpdate: { payload: noPayload, result: noResult },
  /** Sort of the counters list (D-010) or of the blind list. */
  setSortMode: {
    payload: z.discriminatedUnion('list', [
      z.strictObject({ list: z.literal('counters'), mode: counterSortSchema }),
      z.strictObject({ list: z.literal('blind'), mode: blindSortSchema }),
    ]),
    result: noResult,
  },
  /** Override the guessed role of an enemy (D-025); null goes back to the guess. */
  setEnemyRole: {
    payload: z.strictObject({ cellId: z.int().nonnegative(), role: roleSchema.nullable() }),
    result: noResult,
  },
  /** Idle: the position its blocks are about; my most played one goes back to following it (D-114). */
  selectIdleRole: { payload: z.strictObject({ role: idleRoleSchema }), result: noResult },
  /** Idle: the game mode its blocks are about (D-137). */
  selectIdleMode: { payload: z.strictObject({ mode: idleModeSchema }), result: noResult },
  /** Focus a candidate, whose champion sheet champ select shows; null clears it. */
  focusCandidate: { payload: z.strictObject({ championId: championIdSchema.nullable() }), result: noResult },
  /** Put a champion in a personal list, or take it out with null (D-012, D-051). */
  setChampionList: {
    payload: z.strictObject({ championId: championIdSchema, list: championListSchema.nullable() }),
    result: noResult,
  },
  /** Write a matchup note; `myChampionId` null means "any of my champions". */
  setNote: {
    payload: z.strictObject({
      myChampionId: championIdSchema.nullable(),
      vsChampionId: championIdSchema,
      text: z.string().max(2000),
    }),
    result: noResult,
  },
  deleteNote: {
    payload: z.strictObject({ myChampionId: championIdSchema.nullable(), vsChampionId: championIdSchema }),
    result: noResult,
  },
  /** Refresh every source now (idle view only, D-048). */
  refreshData: { payload: noPayload, result: noResult },
  /** Show another variant in the build view (D-052). */
  selectVariant: { payload: z.strictObject(variantRef), result: noResult },
  /** In game: show another build (D-054). */
  selectLiveBuild: { payload: z.strictObject({ variantKey: z.string().min(1).max(200) }), result: noResult },
  /** In game: show another skill order. */
  selectSkillOrder: { payload: z.strictObject({ index: z.int().nonnegative() }), result: noResult },
  /** In game: make a situational item the one in *Buy next*; null gives it back to the rules. */
  pinItem: { payload: z.strictObject({ itemId: itemIdSchema.nullable() }), result: noResult },
  /** Change a variant's rune page for this champ select; the edits are never stored (D-052, D-089). */
  editRunes: { payload: z.strictObject({ ...variantRef, runes: runeSelectionSchema }), result: noResult },
  /** Drop the user's edits to a variant's rune page (*Reset*). */
  resetRunes: { payload: z.strictObject(variantRef), result: noResult },
  /** Import the variant's rune page, with the user's edits, into the Pickwise page (D-027). */
  importRunes: { payload: z.strictObject(variantRef), result: noResult },
  /** Import a summoner spell pair of a variant; Flash goes on the key from the settings (D-052). */
  importSpells: {
    payload: z.strictObject({ ...variantRef, spells: z.tuple([spellIdSchema, spellIdSchema]) }),
    result: noResult,
  },
  /** Open one of the fixed pages in the browser (D-094). */
  openExternal: {
    payload: z.strictObject({
      link: z.enum(Object.keys(EXTERNAL_LINKS) as [ExternalLink, ...ExternalLink[]]),
    }),
    result: noResult,
  },
  /** Move the window to another monitor (D-094). */
  moveToDisplay: { payload: z.strictObject({ displayId: z.number() }), result: noResult },
  /** Names and icons for the renderer, once per patch and locale (M4, M12). */
  getStaticBundle: {
    payload: z.strictObject({ locale: z.string().regex(/^[a-z]{2}_[A-Z]{2}$/) }),
    result: staticBundleSchema,
  },
} as const;

export type IntentName = keyof typeof INTENTS;
export const INTENT_NAMES = Object.keys(INTENTS) as IntentName[];

/** What the renderer passes (`z.input`): optional fields may be left out. */
export type IntentPayload<K extends IntentName> = z.input<(typeof INTENTS)[K]['payload']>;
/** What main receives after validation (`z.output`). */
export type ValidIntentPayload<K extends IntentName> = z.output<(typeof INTENTS)[K]['payload']>;
export type IntentResult<K extends IntentName> = z.output<(typeof INTENTS)[K]['result']>;

/** An intent after validation, as a discriminated union on `name`. */
export type ValidIntent = { [K in IntentName]: { name: K; payload: ValidIntentPayload<K> } }[IntentName];

export type IntentValidation =
  | { ok: true; intent: ValidIntent }
  | { ok: false; error: 'unknownIntent' | 'invalidPayload'; issues: string[] };

/** Validates a raw `{ name, payload }` received over IPC. Never throws. */
export function parseIntent(name: unknown, payload: unknown): IntentValidation {
  if (typeof name !== 'string' || !Object.hasOwn(INTENTS, name)) {
    return { ok: false, error: 'unknownIntent', issues: [`Unknown intent: ${String(name).slice(0, 80)}`] };
  }
  const key = name as IntentName;
  const parsed = INTENTS[key].payload.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'invalidPayload',
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.') || '(payload)'}: ${issue.message}`),
    };
  }
  return { ok: true, intent: { name: key, payload: parsed.data } as ValidIntent };
}

/** Champion lists, re-exported for the renderer's context menu (D-051). */
export const CHAMPION_LISTS = championListSchema.options;

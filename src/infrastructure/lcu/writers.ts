import { z } from 'zod';
import type { RunePagesPort, SummonerSpellsPort } from '../../core/application/ports';
import type { RunePage, RunePageInfo, SpellId } from '../../core/domain/types';
import { LcuFormatError, LcuNotConnectedError, LcuRequestError } from './errors';
import type { LcuGateway } from './gateway';
import { mapRunePages, parseLcu } from './mapping';
import { champSelectSessionSchema, createdRunePageSchema, perksInventorySchema } from './schemas';

/** 4 + 2 runes of the two paths and 3 stat shards, in the client's order. */
export const RUNES_PER_PAGE = 9;

const PAGES_PATH = '/lol-perks/v1/pages';

/** Everything needed to create a page again. No defaults: a missing field must stop the delete. */
const restorablePageSchema = z.object({
  name: z.string(),
  primaryStyleId: z.number().int(),
  subStyleId: z.number().int(),
  selectedPerkIds: z.array(z.number().int()),
  current: z.boolean(),
});

type PageBody = z.output<typeof restorablePageSchema>;

interface OldPage {
  body: PageBody;
  /** Its place in `list()`. */
  position: number;
  /** Every page ID there was before the delete. */
  ids: Set<number>;
}

/** The same styles and runes. The name is not compared: the client may trim or change it. */
function sameRunes(page: RunePageInfo, body: PageBody): boolean {
  const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b).join();
  return (
    page.primaryStyleId === body.primaryStyleId &&
    page.subStyleId === body.subStyleId &&
    sorted(page.runeIds) === sorted(body.selectedPerkIds)
  );
}

/** The import failed after the old page was deleted, and it could not be put back. */
export class RunePageNotRestoredError extends Error {
  constructor(cause: unknown) {
    super('The rune import failed and the previous rune page could not be restored', { cause });
    this.name = 'RunePageNotRestoredError';
  }
}

/** Rune pages (D-027). Which page to replace is decided by the application; this only writes. */
export class LcuRunePages implements RunePagesPort {
  /**
   * Restored pages: new ID to the place the old one had. The client may list a restored page last, and the
   * application picks the page to overwrite by position (D-027), so another one would be lost on a retry.
   */
  private readonly restored = new Map<number, number>();

  constructor(private readonly gateway: LcuGateway) {}

  async list(): Promise<RunePageInfo[]> {
    return this.inPlace(mapRunePages(await this.gateway.get(PAGES_PATH)));
  }

  /** The client's order, with each restored page back where it was. */
  private inPlace(pages: RunePageInfo[]): RunePageInfo[] {
    const ordered = pages.filter((p) => !this.restored.has(p.id));
    for (const [id, position] of [...this.restored].sort((a, b) => a[1] - b[1])) {
      const page = pages.find((p) => p.id === id);
      if (page) ordered.splice(position, 0, page);
    }
    return ordered;
  }

  async capacity(): Promise<{ canAdd: boolean }> {
    const inventory = parseLcu(
      'perks inventory',
      perksInventorySchema,
      await this.gateway.get('/lol-perks/v1/inventory'),
    );
    return { canAdd: inventory.canAddCustomPage };
  }

  /**
   * Replaces the page with this ID, or creates one when `id` is null. Replacing is delete + create, the
   * sequence tested in phase 1; the new page becomes the active one. If the create fails, the old page is
   * created again.
   */
  async replace(id: number | null, page: RunePage): Promise<void> {
    if (page.runeIds.length !== RUNES_PER_PAGE) {
      throw new Error(`A rune page has ${String(RUNES_PER_PAGE)} runes, got ${String(page.runeIds.length)}`);
    }
    const body: PageBody = {
      name: page.name,
      primaryStyleId: page.primaryStyleId,
      subStyleId: page.subStyleId,
      selectedPerkIds: page.runeIds,
      current: true,
    };
    if (id === null) {
      await this.create(body);
      return;
    }
    const old = await this.readBeforeDelete(id);
    await this.gateway.json('DELETE', `${PAGES_PATH}/${String(id)}`);
    this.restored.delete(id);
    try {
      await this.create(body);
    } catch (error) {
      await this.recover(error, old, body);
    }
  }

  private create(body: PageBody): Promise<unknown> {
    return this.gateway.json('POST', PAGES_PATH, body);
  }

  /** The full content of the page about to be deleted, and what is needed to recover. */
  private async readBeforeDelete(id: number): Promise<OldPage> {
    const raw = await this.gateway.get(PAGES_PATH);
    const pages = mapRunePages(raw);
    const index = pages.findIndex((p) => p.id === id);
    const target = pages[index];
    if (!target) throw new Error('That rune page no longer exists');
    if (!target.isEditable) throw new Error('That rune page cannot be edited');
    return {
      body: parseLcu('rune page', restorablePageSchema, (raw as unknown[])[index]),
      position: this.inPlace(pages).findIndex((p) => p.id === id),
      ids: new Set(pages.map((p) => p.id)),
    };
  }

  /**
   * Called when the create failed after the delete. Returns only when the new page turns out to exist;
   * otherwise puts the old one back and throws.
   */
  private async recover(error: unknown, old: OldPage, body: PageBody): Promise<void> {
    // An error status or no client means nothing was created. Anything else (a timeout, a dropped
    // connection) may have created the page, and restoring on top of it would take one more slot.
    const refused = error instanceof LcuRequestError || error instanceof LcuNotConnectedError;
    try {
      if (!refused && (await this.list()).some((p) => !old.ids.has(p.id) && sameRunes(p, body))) return;
      const created = createdRunePageSchema.safeParse(await this.create(old.body));
      // The page is back even when the answer has no ID; only its place is then unknown.
      if (created.success) this.restored.set(created.data.id, old.position);
    } catch {
      throw new RunePageNotRestoredError(error);
    }
    throw error;
  }
}

/** My summoner spells in champ select. */
export class LcuSummonerSpells implements SummonerSpellsPort {
  constructor(private readonly gateway: LcuGateway) {}

  async set(spell1: SpellId, spell2: SpellId): Promise<void> {
    await this.gateway.json('PATCH', '/lol-champ-select/v1/session/my-selection', {
      spell1Id: spell1,
      spell2Id: spell2,
    });
  }

  async current(): Promise<[SpellId, SpellId]> {
    const raw = await this.gateway.getOrNull('/lol-champ-select/v1/session');
    if (raw === null) throw new Error('Not in champ select');
    const session = parseLcu('champ select session', champSelectSessionSchema, raw);
    const me = session.myTeam.find((p) => p.cellId === session.localPlayerCellId);
    if (!me) throw new LcuFormatError('champ select session', ['my cell is not in my team']);
    return [me.spell1Id, me.spell2Id];
  }
}

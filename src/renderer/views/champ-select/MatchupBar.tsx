import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { GameIcon } from '../../components/icons';
import { NoteInput } from '../../components/NoteInput';
import { formatCompact, formatList, formatRate } from '../../lib/format';
import type {
  ChampSelectView,
  ImportStatusView,
  MatchupFocusView,
  VariantSummaryView,
} from '../../../shared/contract';

export function variantLabel(variant: VariantSummaryView, runeName: (id: number) => string): string {
  return variant.name ?? runeName(variant.keystoneId);
}

/** One status line for the import buttons (D-027): what is in the client now. */
export function importStatusText(t: TFunction, status: ImportStatusView, short = false): string {
  switch (status.state) {
    case 'importing':
      return t('import.status.importing');
    case 'imported':
      return short
        ? t(`import.short.${status.what ?? 'both'}`)
        : t(`import.status.imported.${status.what ?? 'both'}`, { page: status.pageName ?? '' });
    case 'changed':
      return t('import.status.changed');
    case 'otherVariant':
      return t('import.status.otherVariant', { page: status.pageName ?? '' });
    case 'failed':
      return t('import.status.failed');
    default:
      return '';
  }
}

/**
 * The bar under the lists (ui-window.md): the focused candidate against the enemy laner, my record and
 * note, the build variant cards and the import buttons (D-013, D-027, D-030).
 */
export function MatchupBar({ focus, role }: { focus: MatchupFocusView; role: ChampSelectView['myRole'] }) {
  const { t } = useTranslation();
  const game = useGameData();
  const intent = useIntent();
  const name = game.championName(focus.championId);
  const vs = focus.vsChampionId === null ? null : game.championName(focus.vsChampionId);
  const title = vs ? t('matchup.title', { name, vs }) : name;
  const record = !vs
    ? t('matchup.noEnemy', { role: t(`roleNoun.${role}`) })
    : focus.record
      ? t('matchup.record', { wins: focus.record.wins, losses: focus.record.losses })
      : t('matchup.noRecord');
  const variants = focus.variants;
  const selected = variants?.find((v) => v.key === focus.selectedVariantKey) ?? variants?.[0] ?? null;
  const busy = !variants;
  const status = importStatusText(t, focus.importStatus, true);

  return (
    <footer className="matchup" aria-live="polite">
      <div className="mu-id">
        <GameIcon src={game.championIcon(focus.championId)} />
        <div>
          <b>{title}</b>
          <span>{record}</span>
        </div>
      </div>
      <NoteInput
        key={`${focus.championId}|${focus.vsChampionId}`}
        myChampionId={focus.championId}
        vsChampionId={focus.vsChampionId}
        value={focus.note}
        label={t('matchup.noteLabel', { title })}
        placeholder={vs ? t('matchup.notePlaceholder') : t('matchup.notePerMatchup')}
      />
      <div className="variants" role="group" aria-label={t('matchup.variants')} aria-busy={busy || undefined}>
        {busy ? (
          <>
            <i className="var sk card" />
            <i className="var sk card" />
          </>
        ) : (
          variants.map((variant) => (
            <button
              key={variant.key}
              type="button"
              className="var"
              aria-pressed={variant.key === selected?.key}
              onClick={() =>
                intent('selectVariant', { championId: focus.championId, variantKey: variant.key })
              }
            >
              <b>{variantLabel(variant, game.runeName)}</b>
              <span className="var-spells">{formatList((variant.spells ?? []).map(game.spellName))}</span>
              <span>
                {t('matchup.variantStats', {
                  wr: formatRate(variant.winRate),
                  games: formatCompact(variant.games),
                })}
              </span>
            </button>
          ))
        )}
      </div>
      <div className="acts">
        <span className="done">{status}</span>
        <button
          type="button"
          className="btn"
          disabled={busy || !selected}
          onClick={() =>
            selected && intent('importRunes', { championId: focus.championId, variantKey: selected.key })
          }
        >
          {t('import.runesButton')}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy || !selected?.spells}
          onClick={() =>
            selected?.spells &&
            intent('importSpells', {
              championId: focus.championId,
              variantKey: selected.key,
              spells: selected.spells,
            })
          }
        >
          {t('import.spellsButton')}
        </button>
      </div>
    </footer>
  );
}

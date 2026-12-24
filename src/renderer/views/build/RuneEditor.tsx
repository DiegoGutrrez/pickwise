import { useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { GameIcon } from '../../components/icons';
import { useTip } from '../../components/overlays';
import { formatRate, formatShare, tone } from '../../lib/format';
import type { BuildVariantView } from '../../../shared/contract';
import { countChanges, isChanged, setPath, setRune, splitPage, statsAt, type RuneSlot } from './rune-edit';

/** Placeholder shaped like the tree: keystone row, three rows, then the secondary and the shards (D-048). */
const SKELETON_COLUMNS = [
  ['sk-ks', 'sk-rs', 'sk-rs', 'sk-rs'],
  ['sk-rs', 'sk-rs', 'sk-rs', 'sk-ss', 'sk-ss'],
];

export function RuneEditorSkeleton() {
  return (
    <div className="tree" aria-busy="true">
      {SKELETON_COLUMNS.map((rows, column) => (
        <div key={column} className="tb">
          {rows.map((size, index) => (
            <div key={index} className="rrow">
              {[0, 1, 2].map((dot) => (
                <i key={dot} className={`sk round ${size}`} />
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * The client's rune editor (D-052, layout C): primary and secondary path, one option lit per row, the
 * shards; under each rune how often this variant takes it, the win rate on hover. It grows with the
 * centre column. Edits are sent to main, which keeps them per champion and variant.
 */
export function RuneEditor({ championId, variant }: { championId: number; variant: BuildVariantView }) {
  const { t } = useTranslation();
  const game = useGameData();
  const intent = useIntent();
  const tip = useTip();
  const trees = game.bundle?.runeTrees ?? [];
  const shardRows = game.bundle?.statShards ?? [[], [], []];
  const page = splitPage(variant.runes);
  const primary = trees.find((tree) => tree.id === page.primary);
  const secondary = trees.find((tree) => tree.id === page.secondary);
  const label = t('build.variantOf', {
    champion: game.championName(championId),
    variant: variant.name ?? game.runeName(variant.keystoneId),
  });
  const changes = countChanges(variant.runes, variant.recommendedRunes);

  const save = (next: typeof variant.runes) => {
    tip.hide();
    if (countChanges(next, variant.recommendedRunes) === 0 && next.primaryStyleId === variant.recommendedRunes.primaryStyleId && next.subStyleId === variant.recommendedRunes.subStyleId) {
      intent('resetRunes', { championId, variantKey: variant.key });
    } else {
      intent('editRunes', { championId, variantKey: variant.key, runes: next });
    }
  };

  const option = (slot: RuneSlot, row: number, runeId: number, lit: boolean) => {
    const stats = statsAt(variant.runeOptions, slot, row, runeId);
    const pct = formatShare(stats?.pickRate ?? 0);
    const name = game.runeName(runeId);
    const changed = lit && isChanged(slot, row, runeId, variant.recommendedRunes);
    const tipContent = () => (
      <>
        <b>{name}</b>
        {game.bundle?.runeText?.[runeId] && (
          <>
            <br />
            {game.bundle.runeText[runeId]}
          </>
        )}
        <br />
        <span className="tsrc">
          {t('build.runeTip', { variant: label, pct })}
          {stats?.winRate !== null && stats?.winRate !== undefined && (
            <>
              {t('build.runeTipWr')}
              <span className={tone(stats.winRate)}>{t('build.runeTipWrValue', { wr: formatRate(stats.winRate) })}</span>
            </>
          )}
        </span>
      </>
    );
    return (
      <button
        key={`${slot}-${row}-${runeId}`}
        type="button"
        className={`ro${slot === 'keystone' ? ' k' : ''}${changed ? ' chg' : ''}`}
        role="radio"
        aria-checked={lit}
        aria-label={t('build.runeAria', { name, pct })}
        onClick={() => save(setRune(variant.runes, trees, slot, row, runeId))}
        onMouseEnter={(event) => tip.show(event.currentTarget, tipContent(), 'below')}
        onMouseLeave={() => tip.hide()}
        onFocus={(event) => tip.show(event.currentTarget, tipContent(), 'below')}
        onBlur={() => tip.hide()}
      >
        <GameIcon src={game.runeIcon(runeId)} />
        <span className="pr">{t('build.pct', { pct })}</span>
      </button>
    );
  };

  const paths = (which: 'primary' | 'secondary', current: number) => (
    <span className="paths" role="radiogroup" aria-label={t(`build.${which}Path`)}>
      {trees
        .filter((tree) => which === 'primary' || tree.id !== page.primary)
        .map((tree) => (
          <button
            key={tree.id}
            type="button"
            className="path"
            role="radio"
            aria-checked={tree.id === current}
            title={game.runeName(tree.id)}
            onClick={() => save(setPath(variant.runes, trees, which, tree.id, variant.runeOptions))}
          >
            <GameIcon src={game.runeIcon(tree.id)} alt={game.runeName(tree.id)} />
          </button>
        ))}
    </span>
  );

  return (
    <>
      <div className="tree">
        <div className="tb">
          <div className="tb-h">
            {paths('primary', page.primary)}
            <span>
              {t('build.primary')} <b>{game.runeName(page.primary)}</b>
            </span>
          </div>
          {primary?.slots.map((ids, index) => (
            <div key={index} className={`rrow${index === 0 ? ' ks' : ''}`} role="radiogroup">
              {ids.map((id) =>
                index === 0
                  ? option('keystone', 0, id, id === page.keystone)
                  : option('rune', index, id, page.runes[index - 1] === id),
              )}
            </div>
          ))}
        </div>
        <div className="tb">
          <div className="tb-h">
            {paths('secondary', page.secondary)}
            <span>
              {t('build.secondary')} <b>{game.runeName(page.secondary)}</b>
            </span>
          </div>
          {secondary?.slots.slice(1).map((ids, index) => (
            <div key={index} className="rrow" role="radiogroup">
              {ids.map((id) => option('secondary', index + 1, id, page.secondaryRunes.includes(id)))}
            </div>
          ))}
          <div className="tb-h mt-1.5">
            <span>{t('build.shards')}</span>
          </div>
          <div className="shards">
            {shardRows.map((ids, row) => (
              <div key={row} className="rrow" role="radiogroup">
                {ids.map((id) => option('shard', row, id, page.shards[row] === id))}
              </div>
            ))}
          </div>
        </div>
      </div>
      {changes > 0 ? (
        <div className="edited">
          {t('build.edited', { count: changes, variant: label })}
          <button type="button" className="link" onClick={() => intent('resetRunes', { championId, variantKey: variant.key })}>
            {t('build.reset')}
          </button>
        </div>
      ) : (
        <p className="tree-legend">{t('build.legend', { variant: label })}</p>
      )}
    </>
  );
}

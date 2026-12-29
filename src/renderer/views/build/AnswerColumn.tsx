import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { useEnv, useGameData, useIntent } from '../../app/environment';
import { WinRate } from '../../components/data';
import { GameIcon } from '../../components/icons';
import { ItemGroups } from '../../components/ItemGroups';
import { JungleCompanions, SupportUpgrades } from '../../components/QuestItems';
import { formatCount, formatShare } from '../../lib/format';
import type { Ability, BuildVariantView, BuildView, AppState } from '../../../shared/contract';
import { importStatusText, variantLabel } from '../champ-select/MatchupBar';

/** Flash's summoner spell ID; the import puts it on the key from the settings (D-052). */
export const FLASH_ID = 4;

/** The pair in import order: Flash on D or on F. */
export function orderForFlash(spells: [number, number], flashKey: 'D' | 'F'): [number, number] {
  const [a, b] = spells;
  if (a !== FLASH_ID && b !== FLASH_ID) return spells;
  const other = a === FLASH_ID ? b : a;
  return flashKey === 'D' ? [FLASH_ID, other] : [other, FLASH_ID];
}

/** The right column of the build view (lighter surface): import, spells, items and skill order. */
export function AnswerColumn({
  state,
  view,
  variant,
  spellIndex,
  onSpellIndex,
}: {
  state: AppState;
  view: BuildView;
  variant: BuildVariantView | null;
  spellIndex: number;
  onSpellIndex: (index: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <aside className="ccol ans scroll-thin" aria-label={t('build.answerLabel')}>
      <div className="blk">
        <h2 className="h">{t('build.import')}</h2>
        <ImportPanel state={state} view={view} variant={variant} spellIndex={spellIndex} />
      </div>
      <div className="blk">
        <h2 className="h">{t('build.spells')}</h2>
        {variant ? (
          <Spells state={state} variant={variant} spellIndex={spellIndex} onSpellIndex={onSpellIndex} />
        ) : (
          <div className="spells">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex gap-1.5 px-2 py-1.5">
                <i className="sk sq size-[34px]" />
                <i className="sk sq size-[34px]" />
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="blk">
        {variant ? (
          <Items variant={variant} />
        ) : (
          <div className="irow">
            {[0, 1, 2, 3, 4].map((index) => (
              <i key={index} className="sk sq mr-3 mb-[30px] size-11" />
            ))}
          </div>
        )}
      </div>
      <div className="blk">
        <h2 className="h">{t('build.skillOrder')}</h2>
        {variant ? <Skills championId={view.championId} variant={variant} /> : <i className="sk line h-[60px] w-[70%]" />}
      </div>
    </aside>
  );
}

function ImportPanel({
  state,
  view,
  variant,
  spellIndex,
}: {
  state: AppState;
  view: BuildView;
  variant: BuildVariantView | null;
  spellIndex: number;
}) {
  const { t } = useTranslation();
  const game = useGameData();
  const intent = useIntent();
  const auto = state.settings.experimental.importOnLockIn;
  const busy = view.loading || !variant;
  const status = view.importStatus;
  // Nothing to write yet while the variant loads: the line stays empty rather than naming an empty page.
  const statusText =
    status.state !== 'idle'
      ? importStatusText(t, status)
      : variant
        ? t('import.status.willWrite', {
            page: t('build.pageName', {
              champion: game.championName(view.championId),
              variant: variantLabel(variant, game.runeName),
            }),
          })
        : '\u00a0';
  const statusClass =
    status.state === 'imported' ? ' ok' : status.state === 'changed' ? ' chg' : status.state === 'failed' ? ' err' : '';

  const spells = variant?.spellPairs[spellIndex]?.spells ?? variant?.spells ?? null;
  const importRunes = () => variant && intent('importRunes', { championId: view.championId, variantKey: variant.key });
  const importSpells = () =>
    variant &&
    spells &&
    intent('importSpells', {
      championId: view.championId,
      variantKey: variant.key,
      spells: orderForFlash(spells, state.settings.build.flashKey),
    });

  return (
    <div className="imp">
      <div className="acts">
        <button
          type="button"
          className="btn pri"
          disabled={busy}
          onClick={() => {
            importRunes();
            importSpells();
          }}
        >
          {t('import.both')}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={importRunes}>
          {t('import.runesOnly')}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={importSpells}>
          {t('import.spellsOnly')}
        </button>
      </div>
      <span className={`stat${statusClass}`} role="status">
        {statusText}
      </span>
      <button
        type="button"
        className="sw"
        role="switch"
        aria-checked={auto}
        title={t('import.onLockInTitle')}
        onClick={() => intent('updateSettings', { experimental: { importOnLockIn: !auto } })}
      >
        <i />
        {t('import.onLockIn')} <span className="exp">{t('common.experimental')}</span>
      </button>
    </div>
  );
}

function Spells({
  state,
  variant,
  spellIndex,
  onSpellIndex,
}: {
  state: AppState;
  variant: BuildVariantView;
  spellIndex: number;
  onSpellIndex: (index: number) => void;
}) {
  const { t } = useTranslation();
  const game = useGameData();
  const intent = useIntent();
  const flashKey = state.settings.build.flashKey;
  return (
    <>
      <div className="spells" role="radiogroup" aria-label={t('build.spells')}>
        {variant.spellPairs.map((pair, index) => {
          const ordered = orderForFlash(pair.spells, flashKey);
          return (
            <button
              key={pair.spells.join('-')}
              type="button"
              className="sp"
              role="radio"
              aria-checked={index === spellIndex}
              onClick={() => onSpellIndex(index)}
            >
              <span className="ics">
                {ordered.map((spell, slot) => (
                  <span key={spell} className="k">
                    <GameIcon src={game.spellIcon(spell)} alt={game.spellName(spell)} />
                    <i>{slot === 0 ? t('build.keyD') : t('build.keyF')}</i>
                  </span>
                ))}
              </span>
              <span className="nm">
                {t('build.spellPair', { a: game.spellName(pair.spells[0]), b: game.spellName(pair.spells[1]) })}
                <span>{t('build.ofGames', { pct: formatShare(pair.pickRate) })}</span>
              </span>
              <WinRate value={pair.winRate} className="wrmid" />
            </button>
          );
        })}
      </div>
      <div className="fkey">
        {t('build.flashOn')}
        <span className="seg" role="group" aria-label={t('build.flashKey')}>
          {(['D', 'F'] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={flashKey === key}
              onClick={() => intent('updateSettings', { build: { flashKey: key } })}
            >
              {key === 'D' ? t('build.keyD') : t('build.keyF')}
            </button>
          ))}
        </span>
      </div>
    </>
  );
}

function Items({ variant }: { variant: BuildVariantView }) {
  const { t } = useTranslation();
  const game = useGameData();
  return (
    <>
      <h2 className="h">{t('build.start')}</h2>
      <div className="start">
        {variant.startingItems.map(({ itemId, count }) => (
          <Fragment key={itemId}>
            <GameIcon src={game.itemIcon(itemId)} alt={game.itemName(itemId)} title={game.itemName(itemId)} />
            {count > 1 && <span className="x">{t('build.times', { count })}</span>}
          </Fragment>
        ))}
      </div>
      {variant.companions.length > 0 && (
        <div className="comp">
          <h3 className="h">{t('companion.title')}</h3>
          <JungleCompanions companions={variant.companions} />
        </div>
      )}
      <h2 className="h">{t('build.core')}</h2>
      <div className="irow">
        {variant.core.map(({ itemId, cost }, index) => (
          <Fragment key={itemId}>
            {index > 0 && (
              <span className="arr" aria-hidden="true">
                {t('build.then')}
              </span>
            )}
            <span className="it" title={game.itemName(itemId)}>
              <GameIcon src={game.itemIcon(itemId)} />
              <span className="in">{game.itemName(itemId)}</span>
              <span className="ic2">{cost > 0 && formatCount(cost)}</span>
            </span>
          </Fragment>
        ))}
      </div>
      {variant.supportUpgrades.length > 0 && (
        <>
          <h3 className="h mt-4">{t('supportItem.title')}</h3>
          <SupportUpgrades upgrades={variant.supportUpgrades} />
        </>
      )}
      {variant.situational.length > 0 && (
        <>
          <h3 className="h mt-4">{t('build.situational')}</h3>
          <ItemGroups groups={variant.situational} />
        </>
      )}
    </>
  );
}

const ABILITY_ROWS: Ability[] = ['Q', 'W', 'E', 'R'];

function Skills({ championId, variant }: { championId: number; variant: BuildVariantView }) {
  const { t } = useTranslation();
  const { bundle } = useEnv();
  const skills = variant.skills;
  if (!skills) return <p className="sub">{t('build.noSkills')}</p>;
  const abilities = bundle?.abilities?.[championId] ?? {};
  return (
    <>
      <div className="sk-max">
        {skills.maxOrder.map((key, index) => (
          <Fragment key={key}>
            {index > 0 && <span className="gt">{t('build.then')}</span>}
            <span className="ab" title={abilities[key]?.name}>
              <GameIcon src={abilities[key]?.icon ?? null} alt={abilities[key]?.name ?? key} />
              <i>{key}</i>
            </span>
          </Fragment>
        ))}
        <span className="sub ml-2">
          {t('build.maxOrder', { start: skills.sequence.slice(0, 3).join(' ') })}
        </span>
      </div>
      <div className="grid18" role="img" aria-label={t('build.skillGrid', { sequence: skills.sequence.join(' ') })}>
        {ABILITY_ROWS.map((key) => (
          <Fragment key={key}>
            <span className="k">{key}</span>
            {Array.from({ length: 18 }, (_, level) => {
              const on = skills.sequence[level] === key;
              return (
                <span key={level} className={`c${on ? ' on' : ''}${on && key === 'R' ? ' r' : ''}`}>
                  {level + 1}
                </span>
              );
            })}
          </Fragment>
        ))}
      </div>
    </>
  );
}

import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { BuildScope } from '../../components/data';
import { DAMAGE_BG, DAMAGE_KINDS, DAMAGE_TEXT } from '../../lib/damage';
import { GameIcon, PositionIcon } from '../../components/icons';
import { NoteInput } from '../../components/NoteInput';
import { formatClock, formatCount, formatList, formatRate, formatShare, tone } from '../../lib/format';
import type { DamageSplitView, BuildVariantView, BuildView as BuildVm, RecommendReason, AppState } from '../../../shared/contract';
import { variantLabel } from '../champ-select/MatchupBar';
import { AnswerColumn } from './AnswerColumn';
import { RuneEditor, RuneEditorSkeleton } from './RuneEditor';

/**
 * The build view after locking (D-052, layout C): them (matchup) → me (variant and runes) → the answer
 * (import, spells, items, skills), as in champ select and in game.
 */
export function BuildView({ state, view }: { state: AppState; view: BuildVm }) {
  const { t } = useTranslation();
  const variant = view.variants.find((v) => v.key === view.selectedVariantKey) ?? view.variants[0] ?? null;
  // The spell pair to import is a choice of this screen only, never stored (D-089); it follows the variant.
  const [spellChoice, setSpellChoice] = useState<{ key: string | null; index: number }>({ key: null, index: 0 });
  const spellIndex = spellChoice.key === variant?.key ? spellChoice.index : (variant?.selectedSpellPair ?? 0);

  return (
    <main className="lay-c">
      <MatchupColumn view={view} />
      <section className="ccol mid scroll-thin" aria-label={t('build.runesLabel')}>
        <h2 className="h">
          {t('build.variant')}
          <BuildScope scope={view.scope} filters={state.filters} />
        </h2>
        <div className="blk">
          <VariantCards view={view} selected={variant} />
          {variant && <Why variant={variant} />}
          {variant && <Focus variant={variant} />}
        </div>
        <h2 className="h">{t('build.runes')}</h2>
        {view.loading || !variant ? <RuneEditorSkeleton /> : <RuneEditor championId={view.championId} variant={variant} />}
      </section>
      <AnswerColumn
        state={state}
        view={view}
        variant={view.loading ? null : variant}
        spellIndex={spellIndex}
        onSpellIndex={(index) => setSpellChoice({ key: variant?.key ?? null, index })}
      />
    </main>
  );
}

function MatchupColumn({ view }: { view: BuildVm }) {
  const { t } = useTranslation();
  const game = useGameData();
  const me = game.championName(view.championId);
  const vs = view.vsChampionId === null ? null : game.championName(view.vsChampionId);
  const adc = view.partnerChampionId === null ? null : game.championName(view.partnerChampionId);
  const team = (ids: (number | null)[], mine: boolean) =>
    ids.map((id, index) =>
      id === null ? (
        <span key={index} className="ph" />
      ) : (
        <GameIcon
          key={index}
          src={game.championIcon(id)}
          alt={game.championName(id)}
          title={game.championName(id)}
          className={mine && id === view.championId ? 'me' : ''}
        />
      ),
    );
  const recordLine = [
    view.record ? t('matchup.record', { wins: view.record.wins, losses: view.record.losses }) : t('matchup.noRecord'),
    adc ? t('build.withAdc', { name: adc }) : null,
  ]
    .filter(Boolean)
    .join(t('common.separator'));

  return (
    <section className="ccol scroll-thin" aria-label={t('build.matchupLabel')}>
      <div className="c-lock">
        <div className="lock">
          <GameIcon src={game.championIcon(view.championId)} className="me" />
          <div>
            <div className="nm">{me}</div>
            <div className="st">
              <PositionIcon role={view.role} />
              {t('build.lockedIn', { role: t(`role.${view.role}`) })}
            </div>
          </div>
        </div>
        <span className="timer">
          {view.finalizationMs === null ? null : view.finalizationMs > 0 ? (
            <Trans i18nKey="build.gameStarts" values={{ time: formatClock(view.finalizationMs) }} components={{ b: <b /> }} />
          ) : (
            <b>{t('build.loadingIntoGame')}</b>
          )}
        </span>
      </div>
      <div className="blk teams">
        <div className="tm">
          <span className="lb">{t('build.enemy')}</span>
          {team(view.enemyTeam, false)}
        </div>
        <div className="tm">
          <span className="lb">{t('build.yours')}</span>
          {team(view.myTeam, true)}
        </div>
        <LaneWinRates view={view} />
      </div>
      <div className="blk">
        <h3 className="h">{vs ? t('matchup.title', { name: me, vs }) : me}</h3>
        <p className="sub mb-2">{vs ? recordLine : t('matchup.noEnemy', { role: t(`roleNoun.${view.role}`) })}</p>
        <NoteInput
          key={`${view.championId}|${view.vsChampionId}`}
          myChampionId={view.championId}
          vsChampionId={view.vsChampionId}
          value={view.note}
          label={t('matchup.noteLabel', { title: vs ? t('matchup.title', { name: me, vs }) : me })}
          placeholder={vs ? t('matchup.notePlaceholder') : t('matchup.notePerMatchup')}
        />
      </div>
      {view.damage && <DamageBlock title={t('build.theirDamage')} damage={view.damage} />}
      {view.myDamage && <DamageBlock title={t('build.myDamage')} damage={view.myDamage} />}
      {view.threats.length > 0 && (
        <div className="blk">
          {view.threats.map((threat) => (
            <div key={threat.kind} className="threat">
              <span className="tn">{t(`build.threat.${threat.kind}`)}</span>
              <span className="cs">
                {threat.championIds.map((id) => (
                  <GameIcon key={id} src={game.championIcon(id)} />
                ))}
                {formatList(threat.championIds.map(game.championName))}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Under each lane, how my team's champion does against the enemy's (D-149). */
function LaneWinRates({ view }: { view: BuildVm }) {
  const { t } = useTranslation();
  const game = useGameData();
  if (!view.laneMatchups.some((lane) => lane.loading || lane.winRate !== null)) return null;
  return (
    <div className="tm">
      <span className="lb">{t('build.laneWinRate')}</span>
      {view.laneMatchups.map(({ winRate, games, lowSample, loading }, index) => {
        const mine = view.myTeam[index] ?? null;
        const theirs = view.enemyTeam[index] ?? null;
        if (loading) return <i key={index} className="sk lw-sk" />;
        if (winRate === null || mine === null || theirs === null) {
          return (
            <span key={index} className="lw none" title={t('build.laneNoData')}>
              {t('build.laneNone')}
            </span>
          );
        }
        const tip = t(lowSample ? 'build.laneTipLow' : 'build.laneTip', {
          mine: game.championName(mine),
          theirs: game.championName(theirs),
          wr: formatRate(winRate),
          games: formatCount(games),
        });
        return (
          <span
            key={index}
            className={`lw ${tone(winRate)} ${lowSample ? 'low' : ''}`}
            role="img"
            title={tip}
            aria-label={tip}
          >
            {formatRate(winRate)}
          </span>
        );
      })}
    </div>
  );
}

function VariantCards({ view, selected }: { view: BuildVm; selected: BuildVariantView | null }) {
  const { t } = useTranslation();
  const game = useGameData();
  const intent = useIntent();
  if (view.loading || view.variants.length === 0) {
    return (
      <div className="vcards">
        {[0, 1].map((index) => (
          <i key={index} className="sk card h-16 w-[220px]" />
        ))}
      </div>
    );
  }
  return (
    <div className="vcards" role="radiogroup" aria-label={t('matchup.variants')}>
      {view.variants.map((variant) => {
        const keystone = variant.runes.runeIds[0] ?? variant.keystoneId;
        return (
          <button
            key={variant.key}
            type="button"
            className="vc"
            role="radio"
            aria-checked={variant.key === selected?.key}
            aria-pressed={variant.key === selected?.key}
            onClick={() => intent('selectVariant', { championId: view.championId, variantKey: variant.key })}
          >
            <GameIcon src={game.runeIcon(keystone)} className="ks-ic" />
            <span className="vn">
              {variantLabel(variant, game.runeName)}
              {variant.recommended && <span className="rec">{t('build.recommended')}</span>}
            </span>
            <span className="vs">
              {t('build.variantStats', { keystone: game.runeName(keystone), games: formatCount(variant.games) })}
            </span>
            <span className={`wrmid ${variant.winRate >= 50 ? 'up' : 'down'}`}>
              {variant.winRate.toFixed(1)}
              <small>{t('format.percentSign')}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** *Recommended: it has the best win rate.* (D-090) */
function Why({ variant }: { variant: BuildVariantView }) {
  const { t } = useTranslation();
  const reason = (r: RecommendReason, index: number) => {
    switch (r.kind) {
      case 'winRate':
        return <span key={index}>{t('build.why.winRate')}</span>;
      case 'mostPlayed':
        return <span key={index}>{t('build.why.mostPlayed')}</span>;
    }
  };
  if (variant.recommended && variant.reasons.length > 0) {
    const parts = variant.reasons.map(reason);
    return (
      <p className="why mt-2.5">
        {t('build.why.recommended')}{' '}
        {parts.map((part, index) => (
          <span key={index}>
            {index > 0 && (index === parts.length - 1 ? t('build.why.and') : t('build.why.comma'))}
            {part}
          </span>
        ))}
        {t('build.why.end')}
      </p>
    );
  }
  if (variant.purpose) return <p className="why mt-2.5">{variant.purpose}</p>;
  return null;
}

/** What the build's items give, as a guide for whoever does not know them (D-055). Hidden without marks. */
function Focus({ variant }: { variant: BuildVariantView }) {
  const { t } = useTranslation();
  if (variant.focus.length === 0) return null;
  return (
    <ul className="foc mt-2.5" aria-label={t('build.focusLabel')}>
      {variant.focus.map(({ axis, marks }) => {
        const name = t(`build.focus.${axis}`);
        return (
          <li key={axis}>
            <span className="pips" role="img" aria-label={t('build.focusMarks', { axis: name, marks })}>
              {[1, 2, 3].map((mark) => (
                <i key={mark} className={mark <= marks ? 'on' : ''} />
              ))}
            </span>
            <span aria-hidden="true">{name}</span>
          </li>
        );
      })}
    </ul>
  );
}

function DamageBlock({ title, damage }: { title: string; damage: DamageSplitView }) {
  const { t } = useTranslation();
  return (
    <div className="blk">
      <h3 className="h">{title}</h3>
      <div
        className="dmg"
        role="img"
        aria-label={t('build.damageAria', {
          physical: formatShare(damage.physical),
          magic: formatShare(damage.magic),
          true: formatShare(damage.true),
        })}
      >
        {DAMAGE_KINDS.map((kind) => (
          <i key={kind} className={DAMAGE_BG[kind]} style={{ width: `${damage[kind] * 100}%` }} />
        ))}
      </div>
      <div className="dmg-l">
        {DAMAGE_KINDS.map((kind) => (
          <span key={kind}>
            <b className={DAMAGE_TEXT[kind]}>{t('build.pct', { pct: formatShare(damage[kind]) })}</b>{' '}
            {t(`build.damage.${kind}`)}
          </span>
        ))}
      </div>
    </div>
  );
}

/* *This game*: what to buy now and why, the Control Ward, and what fits this game; below, the
   champion's items by what they are for. */
import { Trans, useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { formatCompact, formatCount, formatList, formatSigned } from '../../lib/format';
import type { AppState, EvidenceView, InGameAdviceView, InGameView } from '../../../shared/contract';
import { ItemGroups } from '../../components/ItemGroups';
import { Champion, Item, Bar, Card, useHover } from './shared';

const CONTROL_WARD = 2055;
const CONTROL_WARD_GOLD = 75;
const BOLD = { b: <b /> };

type Reason = NonNullable<InGameAdviceView['next']>['reason'];

/** The words for a reason: its tag and effect, naming my ADC where they are about them. */
function useReason(partnerId: number | null) {
  const { t } = useTranslation();
  const data = useGameData();
  const partner = partnerId === null ? t('inGame.yourAdc') : data.championName(partnerId);
  return {
    partner,
    tag: (reason: Reason) => t(`inGame.tag.${reason}`, { partner }),
    effect: (reason: Reason) => (
      <Trans i18nKey={`inGame.effect.${reason}`} values={{ partner }} components={BOLD} />
    ),
  };
}

const percent = (impact: number) => `${formatSigned(impact)}%`;

export function ThisGame({ state, view }: { state: AppState; view: InGameView }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const started = view.gameTimeS !== null;
  return (
    <>
      <div className="ig-hd">
        <span className="ig-side game">{t('inGame.gameLabel')}</span>
        <h2>{t('inGame.buyNext')}</h2>
      </div>
      {view.advice ? (
        <Advice state={state} view={view} advice={view.advice} />
      ) : !started && view.plan ? (
        <StartingItems items={view.plan.start.items} />
      ) : (
        <Loading />
      )}
      {view.itemGroups.length > 0 && (
        <div className="ig-sec">
          <h3>
            {t('itemUse.title')} <span className="ig-sub">{t('itemUse.sub')}</span>
          </h3>
          <ItemGroups
            groups={view.itemGroups}
            onPick={view.advice ? (itemId) => intent('pinItem', { itemId }) : undefined}
          />
        </div>
      )}
    </>
  );
}

function StartingItems({ items }: { items: { itemId: number; count: number }[] }) {
  const { t } = useTranslation();
  const data = useGameData();
  const cost = (id: number) => data.bundle?.itemCost?.[id] ?? 0;
  const first = items[0];
  if (!first) return null;
  return (
    <div className="ig-next">
      <div className="ig-next-id">
        <Item id={first.itemId} />
        <div>
          <div className="ig-n">{t('inGame.startingItems')}</div>
          <div className="ig-kpis">
            <div>
              <span className="ig-v gold">
                {formatCount(items.reduce((sum, i) => sum + cost(i.itemId) * i.count, 0))}
              </span>
              <span className="ig-k">{t('inGame.startingGold')}</span>
            </div>
          </div>
        </div>
      </div>
      <div className="ig-parts">
        {items.map(({ itemId, count }) => (
          <span key={itemId} className="ig-part">
            <Item id={itemId} />
            <span>
              {count > 1 && `${count}× `}
              {data.itemName(itemId)}
            </span>{' '}
            <b>{formatCount(cost(itemId) * count)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function Advice({ state, view, advice }: { state: AppState; view: InGameView; advice: InGameAdviceView }) {
  const { t } = useTranslation();
  const data = useGameData();
  const intent = useIntent();
  const hover = useHover();
  const reason = useReason(advice.partnerId);
  const { next, fits, buildNext } = advice;
  const selected = view.builds.find((build) => build.key === view.selectedBuildKey);
  const buildName = (build: InGameView['builds'][number]) => build.name ?? data.runeName(build.keystoneId);
  const names = (ids: number[]) =>
    ids.length === 0 ? t('inGame.none') : formatList(ids.map((id) => data.itemName(id)));
  const rows = advice.situational.filter((item) => !item.selected);

  const tip = (itemId: number, why: Reason, impact: number | null, games: number | null) => (
    <>
      <b>{data.itemName(itemId)}</b>: {reason.effect(why)}.
      {impact !== null && (
        <>
          <br />
          {t('inGame.tipImpact', {
            impact: percent(impact),
            tier: t(`tier.${state.filters.tier}`),
            region: t(`region.${state.filters.region}` as 'region.WORLD'),
          })}
        </>
      )}
      {games !== null && view.championId !== null && (
        <>
          <br />
          <span className="tsrc">
            {t('inGame.tipGames', {
              games: formatCount(games),
              champion: data.championName(view.championId),
            })}
          </span>
        </>
      )}
    </>
  );

  return (
    <>
      <div className="ig-next" aria-live="polite">
        {next ? (
          <>
            <div className="ig-next-id">
              <Item id={next.itemId} />
              <div>
                <div className="ig-n">{data.itemName(next.itemId)}</div>
                <div className="ig-kpis">
                  <div>
                    <span className="ig-v gold">{formatCount(next.cost)}</span>
                    <span className="ig-k">{t('inGame.gold')}</span>
                  </div>
                  {next.impact !== null && (
                    <div>
                      <span className={`ig-v ${next.impact >= 0 ? 'up' : 'down'}`}>
                        {percent(next.impact)}
                      </span>
                      <span className="ig-k">{t('inGame.impact')}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div
              className={`ig-why t-${next.reason}`}
              {...hover(tip(next.itemId, next.reason, next.impact, next.games))}
            >
              <div className="ig-why-h">
                <span className="ig-tag">{reason.tag(next.reason)}</span>
                <span className="ig-fx">{reason.effect(next.reason)}</span>
              </div>
              {next.champions.length > 0 && (
                <div className="ig-ev-l">
                  {next.champions.map((champion) => (
                    <Evidence key={champion.championId} evidence={champion} reason={next.reason} />
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <p className="ig-sub">{t('inGame.nothingNext')}</p>
        )}
      </div>

      {advice.noControlWard && (
        <p className="ig-ward">
          <Item id={CONTROL_WARD} />
          <span>
            <Trans i18nKey="inGame.ward" values={{ gold: CONTROL_WARD_GOLD }} components={BOLD} />
          </span>
        </p>
      )}

      {(fits || rows.length > 0 || buildNext) && (
        <div className="ig-sec">
          <h3>
            {t('inGame.fitsTitle')} <span className="ig-sub">{t('inGame.fitsSub')}</span>
          </h3>
          <div className="ig-rows">
            {fits &&
              (fits.followed
                ? selected && (
                    <p className="ig-okline">
                      <Trans
                        i18nKey="inGame.fitsAlready"
                        values={{ name: buildName(selected), matched: fits.items.length, total: fits.total }}
                        components={BOLD}
                      />
                    </p>
                  )
                : view.builds
                    .filter((build) => build.key === fits.key)
                    .map((build) => (
                      <button
                        key={build.key}
                        type="button"
                        className="ig-row fit"
                        onClick={() => intent('selectLiveBuild', { variantKey: build.key })}
                      >
                        {build.signatureItemId !== null ? <Item id={build.signatureItemId} /> : <span />}
                        <span className="ig-rw">
                          <span className="ig-rn">{t('inGame.fitsBetter', { name: buildName(build) })}</span>
                          <span className="ig-rm">
                            {fits.championIds.map((id) => (
                              <Champion key={id} id={id} />
                            ))}
                            <span>
                              {t('inGame.fitsHas', { items: names(fits.items), own: names(fits.ownItems) })}
                            </span>
                          </span>
                        </span>
                        <span className="ig-num">
                          <span className="ig-go">{t('inGame.follow')}</span>
                          <span className="ig-sub">{build.winRate.toFixed(1)}%</span>
                        </span>
                      </button>
                    )))}
            {rows.map((item) => (
              <button
                key={item.itemId}
                type="button"
                className="ig-row"
                onClick={() => intent('pinItem', { itemId: item.itemId })}
                {...hover(tip(item.itemId, item.need, item.impact, item.games))}
              >
                <Item id={item.itemId} title={false} />
                <span className="ig-rw">
                  <span className="ig-rn">{data.itemName(item.itemId)}</span>
                  <span className="ig-rm">
                    <span className={`ig-tg t-${item.need}`}>{reason.tag(item.need)}</span>
                    {item.championIds.map((id) => (
                      <Champion key={id} id={id} />
                    ))}
                    <span className="ig-fx">{reason.effect(item.need)}</span>
                  </span>
                </span>
                <span className="ig-num">
                  <span className="ig-cost">{formatCount(item.cost)}</span>
                  {item.impact !== null && (
                    <span className={`ig-imp ${item.impact >= 0 ? 'up' : 'down'}`}>
                      {percent(item.impact)}
                    </span>
                  )}
                </span>
              </button>
            ))}
            {buildNext && selected && (
              <button
                type="button"
                className="ig-row plain"
                onClick={() => intent('pinItem', { itemId: buildNext.itemId })}
              >
                <Item id={buildNext.itemId} />
                <span className="ig-rw">
                  <span className="ig-rn">
                    {t('inGame.orFollow', { name: data.itemName(buildNext.itemId) })}
                  </span>
                  <span className="ig-rm">{t('inGame.orFollowSub', { build: buildName(selected) })}</span>
                </span>
                <span className="ig-num">
                  <span className="ig-cost">{formatCount(buildNext.cost)}</span>
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Evidence({ evidence, reason }: { evidence: EvidenceView; reason: Reason }) {
  const { t } = useTranslation();
  const data = useGameData();
  const { championId, value, unit, rank } = evidence;
  return (
    <div className="ig-evr">
      <Champion id={championId} />
      <span className="ig-t">
        <b>{data.championName(championId)}</b>
        <span>{t(`inGame.line.${reason as 'heal'}`)}</span>
      </span>
      <span className="ig-nv">
        <span className="ig-v">{unit === 'itemGold' ? formatCompact(value) : value}</span>
        <span className="ig-k">
          {unit === 'itemGold'
            ? t('inGame.inItems', { rank: t(`inGame.rank.${(rank ?? 1) as 1}`) })
            : t(`inGame.unit.${unit}`)}
        </span>
      </span>
    </div>
  );
}

function Loading() {
  const { t } = useTranslation();
  return (
    <div aria-busy="true">
      <div className="ig-next">
        <div className="ig-next-id">
          <Card w={68} h={68} />
          <span>
            <Bar w="70%" h={24} />
            <span className="ig-gap" />
            <Bar w="45%" h={12} />
          </span>
        </div>
        <span className="ig-gap big" />
        <Card w="100%" h={110} />
      </div>
      <div className="ig-sec">
        <h3>{t('inGame.fitsTitle')}</h3>
        <div className="ig-rows">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="ig-row">
              <Card w={38} h={38} />
              <span className="ig-rw">
                <Bar w="60%" h={13} />
                <Bar w="85%" h={10} />
              </span>
              <Bar w={36} h={12} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

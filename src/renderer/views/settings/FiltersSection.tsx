import { useTranslation } from 'react-i18next';
import { useIntent } from '../../app/environment';
import type { Tier, AppState } from '../../../shared/contract';
import { SettingRow, Switch } from './controls';

const TIERS: Tier[] = [
  'MASTER_PLUS',
  'DIAMOND_PLUS',
  'EMERALD_PLUS',
  'PLATINUM_PLUS',
  'GOLD',
  'SILVER',
  'BRONZE',
  'ALL',
];
const REGIONS = ['WORLD', 'EUW', 'EUNE', 'NA', 'KR'] as const;

export function FiltersSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const { tier, region } = state.settings.filters;
  const follows = tier === 'fromRank';
  // What "my rank" resolves to; main publishes it as the default tier.
  const ranked = state.filters.defaults.tier;
  const patches = state.availablePatches ?? [];
  const current = patches[0] ?? state.filters.patch;
  return (
    <>
      <p className="st-lead">{t('settings.filters.lead')}</p>
      <SettingRow
        title={t('settings.filters.rank')}
        description={
          follows ? t('settings.filters.follows', { tier: t(`tier.${ranked}`) }) : t('settings.filters.fixed')
        }
      >
        <span className="st-pair">
          <Switch
            label={t('settings.filters.followRank')}
            checked={follows}
            onChange={(value) => intent('updateSettings', { filters: { tier: value ? 'fromRank' : ranked } })}
          />
          <select
            className="st-select"
            aria-label={t('settings.filters.rank')}
            value={follows ? ranked : tier}
            disabled={follows}
            onChange={(event) => intent('updateSettings', { filters: { tier: event.target.value as Tier } })}
          >
            {TIERS.map((value) => (
              <option key={value} value={value}>
                {t(`tier.${value}`)}
              </option>
            ))}
          </select>
        </span>
      </SettingRow>
      <SettingRow title={t('settings.filters.region')} description={t('settings.filters.regionDesc')}>
        <select
          className="st-select"
          aria-label={t('settings.filters.region')}
          value={region}
          onChange={(event) =>
            intent('updateSettings', { filters: { region: event.target.value as typeof region } })
          }
        >
          {REGIONS.map((value) => (
            <option key={value} value={value}>
              {value === 'WORLD'
                ? t('settings.filters.regionDefault', { name: t(`region.${value}`) })
                : t(`region.${value}`)}
            </option>
          ))}
        </select>
      </SettingRow>
      <SettingRow title={t('settings.filters.patch')} description={t('settings.filters.patchDesc')}>
        <select
          className="st-select"
          aria-label={t('settings.filters.patch')}
          value={state.filters.patch === current ? '' : (state.filters.patch ?? '')}
          onChange={(event) =>
            intent('updateSettings', {
              filters: { patch: event.target.value === '' ? null : event.target.value },
            })
          }
        >
          <option value="">
            {current
              ? t('settings.filters.patchCurrent', { patch: current })
              : t('settings.filters.patchUnknown')}
          </option>
          {patches.slice(1).map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </SettingRow>
    </>
  );
}

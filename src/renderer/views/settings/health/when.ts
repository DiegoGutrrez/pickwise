import { useTranslation } from 'react-i18next';
import { useEnv } from '../../../app/environment';
import { dataAge } from '../../../lib/format';

/** *12 min ago*; null when there is no date. */
export function useWhen() {
  const { t } = useTranslation();
  const { now } = useEnv();
  return (iso: string | null): string | null => {
    const age = dataAge(iso, now());
    if (age.kind === 'none') return null;
    return age.kind === 'justNow'
      ? t('settings.sources.ago.justNow')
      : t(`settings.sources.ago.${age.kind}`, { count: age.count });
  };
}

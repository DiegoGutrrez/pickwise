import { useTranslation } from 'react-i18next';
import type { AppState } from '../../shared/contract';
import { useIntent } from '../app/environment';
import { DownloadIcon } from './icons';

/**
 * The card that there is a new version of Pickwise (D-136, D-147), in the bottom right corner. Main leaves
 * it out during champ select and games, so it can cover what is under it.
 */
export function UpdateNotice({ update }: { update: AppState['update'] }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const asks = update?.step === 'available' || update?.step === 'failed';
  return (
    <div role="status" data-notice="update">
      {update && (
        <div className={`update-card is-${update.step}`}>
          <span className="mark">
            <DownloadIcon />
          </span>
          <div>
            <small>{t(`shell.update.title.${update.step}`)}</small>
            <b>{t('shell.update.name', { version: update.version })}</b>
          </div>
          <p>{t(`shell.update.${update.step}`)}</p>
          {/* Not text of the live region: a screen reader would read every step of it. */}
          {update.step === 'downloading' && (
            <div className="bar" aria-hidden="true">
              <i style={{ width: `${update.percent}%` }} />
            </div>
          )}
          {asks && (
            <div className="acts">
              <button type="button" className="main" onClick={() => intent('installUpdate', {})}>
                {t(update.step === 'failed' ? 'shell.update.retry' : 'shell.update.install')}
              </button>
              <button type="button" onClick={() => intent('dismissUpdate', {})}>
                {t('shell.update.later')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

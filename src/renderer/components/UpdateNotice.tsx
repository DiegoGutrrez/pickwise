import { useTranslation } from 'react-i18next';
import type { AppState } from '../../shared/contract';
import { useIntent } from '../app/environment';
import { CloseIcon } from './icons';

/**
 * The notice that there is a new version of Pickwise (D-136), in a line of its own like the patch notice.
 * Main leaves it out during champ select and games.
 */
export function UpdateNotice({ update }: { update: AppState['update'] }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const asks = update?.step === 'available' || update?.step === 'failed';
  return (
    <div className="notice" role="status">
      {update && (
        <div className="toast">
          <span>{t(`shell.update.${update.step}`, { version: update.version })}</span>
          {/* Outside the live region's text: a screen reader would read every step of it. */}
          {update.step === 'downloading' && <span aria-hidden="true">{`${update.percent}%`}</span>}
          {asks && (
            <>
              <button type="button" onClick={() => intent('installUpdate', {})}>
                {t(update.step === 'failed' ? 'shell.update.retry' : 'shell.update.install')}
              </button>
              <button
                type="button"
                className="ib"
                aria-label={t('shell.closeNotice')}
                onClick={() => intent('dismissUpdate', {})}
              >
                <CloseIcon />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

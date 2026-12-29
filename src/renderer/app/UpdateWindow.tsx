import { useTranslation } from 'react-i18next';
import type { AppState, PickwiseBridge } from '../../shared/contract';
import { Logo } from '../components/Logo';
import { useAppStore } from './store';

/**
 * The small window that takes the place of Pickwise while it updates (D-164): the logo, the version and how far
 * it is. The installer draws the same one (`build/installer.nsh`), so a change of look goes in both.
 */
export function UpdateWindow({ bridge }: { bridge: PickwiseBridge }) {
  const { t } = useTranslation();
  const update = useAppStore((store): AppState['update'] => store.state?.update);
  const step = update?.step;
  return (
    <main className={`updating is-${step}`}>
      <Logo label={t('app.name')} />
      {update && (
        <>
          <h1>{t('updateWindow.title', { version: update.version })}</h1>
          {step === 'failed' ? (
            <>
              <p role="alert">{t('shell.update.failed')}</p>
              <div className="acts">
                <button
                  type="button"
                  className="main"
                  onClick={() => void bridge.invoke('installUpdate', {})}
                >
                  {t('shell.update.retry')}
                </button>
                <button type="button" onClick={() => window.close()}>
                  {t('updateWindow.back')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div
                className="bar"
                role="progressbar"
                aria-label={t('updateWindow.title', { version: update.version })}
                aria-valuenow={step === 'ready' ? undefined : update.percent}
              >
                <i style={step === 'ready' ? undefined : { width: `${update.percent}%` }} />
              </div>
              <p>
                {step === 'ready'
                  ? t('updateWindow.installing')
                  : t('updateWindow.downloading', { percent: update.percent })}
              </p>
            </>
          )}
        </>
      )}
    </main>
  );
}

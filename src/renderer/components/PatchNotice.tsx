import { useTranslation } from 'react-i18next';
import { useIntent } from '../app/environment';
import { CloseIcon } from './icons';

/**
 * The notice that a new patch is out (D-096). It takes its own line under the header, so it covers nothing,
 * and stays until closed. The status region is always there, so screen readers announce what appears in it.
 */
export function PatchNotice({ patch }: { patch: string | null }) {
  const { t } = useTranslation();
  const intent = useIntent();
  return (
    <div className="notice" role="status">
      {patch !== null && (
        <div className="toast">
          <span>{t('shell.newPatch', { patch })}</span>
          <button
            type="button"
            className="ib"
            aria-label={t('shell.closeNotice')}
            onClick={() => intent('dismissPatchNotice', {})}
          >
            <CloseIcon />
          </button>
        </div>
      )}
    </div>
  );
}

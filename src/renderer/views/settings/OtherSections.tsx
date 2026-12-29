import { EXTERNAL_LINKS } from '../../../shared/contract';
import { useTranslation } from 'react-i18next';
import { useIntent } from '../../app/environment';
import type { AppState } from '../../../shared/contract';
import { previewSound, SOUND_IDS } from '../../lib/sounds';
import { SettingRow, Switch } from './controls';
import { usePending } from './usePending';

const SIZES = [90, 100, 110, 125, 150] as const;
// The only language for now.
const LANGUAGE = 'en';
const KEYS = ['D', 'F'] as const;

export function BuildSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  return (
    <>
      <p className="st-lead">{t('settings.build.lead')}</p>
      <SettingRow title={t('settings.build.flash')} description={t('settings.build.flashDesc')}>
        <span className="seg" role="group" aria-label={t('settings.build.flash')}>
          {KEYS.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={state.settings.build.flashKey === key}
              onClick={() => intent('updateSettings', { build: { flashKey: key } })}
            >
              {t(`settings.build.key${key}`)}
            </button>
          ))}
        </span>
      </SettingRow>
    </>
  );
}

export function SoundsSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const [volume, sendVolume] = usePending(state.settings.sounds.volume);
  const percent = t('settings.sounds.percent', { volume });
  return (
    <>
      <SettingRow title={t('settings.sounds.objectives')} description={t('settings.sounds.objectivesDesc')}>
        <Switch
          label={t('settings.sounds.objectives')}
          checked={state.settings.sounds.objectives}
          onChange={(objectives) => intent('updateSettings', { sounds: { objectives } })}
        />
      </SettingRow>
      <SettingRow title={t('settings.sounds.volume')} description={t('settings.sounds.volumeDesc')}>
        <span className="st-vol">
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            aria-label={t('settings.sounds.volume')}
            aria-valuetext={percent}
            value={volume}
            onChange={(event) => {
              const next = Number(event.target.value);
              sendVolume(next, { sounds: { volume: next } });
            }}
          />
          <output>{percent}</output>
        </span>
      </SettingRow>
      <SettingRow title={t('settings.sounds.listen')}>
        <span className="st-pair" role="group" aria-label={t('settings.sounds.listen')}>
          {SOUND_IDS.map((id) => (
            <button key={id} type="button" className="btn" onClick={() => previewSound(id)}>
              {t(`settings.sounds.${id}`)}
            </button>
          ))}
        </span>
      </SettingRow>
    </>
  );
}

export function ExperimentalSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const { importOnLockIn } = state.settings.experimental;
  return (
    <>
      <p className="st-lead">{t('settings.experimental.lead')}</p>
      <SettingRow
        title={t('settings.experimental.lockIn')}
        description={t('settings.experimental.lockInDesc')}
      >
        <Switch
          label={t('settings.experimental.lockIn')}
          checked={importOnLockIn}
          onChange={(value) => intent('updateSettings', { experimental: { importOnLockIn: value } })}
        />
      </SettingRow>
    </>
  );
}

/** Interface size only: the contract does not list the displays, so there is no display picker yet. */
export function WindowSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const displays = state.displays ?? [];
  return (
    <>
      <SettingRow title={t('settings.window.size')} description={t('settings.window.sizeDesc')}>
        <span className="seg" role="group" aria-label={t('settings.window.size')}>
          {SIZES.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={state.settings.window.interfaceSize === size}
              onClick={() => intent('updateSettings', { window: { interfaceSize: size } })}
            >
              {t('settings.window.percent', { size })}
            </button>
          ))}
        </span>
      </SettingRow>
      {displays.length > 1 && (
        <SettingRow title={t('settings.window.display')} description={t('settings.window.displayDesc')}>
          <span className="seg" role="group" aria-label={t('settings.window.display')}>
            {displays.map((display, index) => (
              <button
                key={display.id}
                type="button"
                aria-pressed={display.current}
                onClick={() => intent('moveToDisplay', { displayId: display.id })}
              >
                {t(display.primary ? 'settings.window.displayPrimary' : 'settings.window.displayName', {
                  name: display.label || index + 1,
                  width: display.width,
                  height: display.height,
                })}
              </button>
            ))}
          </span>
        </SettingRow>
      )}
    </>
  );
}

export function LanguageSection() {
  const { t } = useTranslation();
  const intent = useIntent();
  return (
    <SettingRow title={t('settings.language.label')} description={t('settings.language.desc')}>
      <select
        className="st-select"
        aria-label={t('settings.language.label')}
        value={LANGUAGE}
        onChange={() => intent('updateSettings', { language: LANGUAGE })}
      >
        <option value={LANGUAGE}>{t('settings.language.english')}</option>
      </select>
    </SettingRow>
  );
}

/** Looks for a new version now, or installs the one found, also after closing its notice (D-147). */
function UpdatesRow({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const { status = null, found = null } = state.updateCheck ?? {};
  const working = state.update?.step === 'downloading' || state.update?.step === 'ready';
  return (
    <SettingRow
      title={t('settings.about.updates.title')}
      description={
        <span role="status">
          {found && status !== 'checking'
            ? t('settings.about.updates.found', { version: found })
            : t(`settings.about.updates.${status ?? 'idle'}`)}
        </span>
      }
    >
      <button
        type="button"
        className="btn"
        disabled={status === 'checking' || working}
        onClick={() => intent(found ? 'installUpdate' : 'checkForUpdates', {})}
      >
        {t(found ? 'settings.about.updates.install' : 'settings.about.updates.check')}
      </button>
    </SettingRow>
  );
}

export function AboutSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  return (
    <>
      <SettingRow
        title={
          state.appVersion
            ? t('settings.about.version', { version: state.appVersion })
            : t('settings.about.name')
        }
        description={t('settings.about.licence')}
      />
      <UpdatesRow state={state} />
      <SettingRow title={t('settings.about.source')}>
        {/* The window denies navigation: main opens its own fixed address in the browser (D-094). */}
        <button
          type="button"
          className="st-url"
          onClick={() => intent('openExternal', { link: 'sourceCode' })}
        >
          {EXTERNAL_LINKS.sourceCode}
        </button>
      </SettingRow>
      <SettingRow title={t('settings.about.data')} description={t('settings.about.dataDesc')} />
      <p className="st-legal">{t('settings.about.legal')}</p>
    </>
  );
}

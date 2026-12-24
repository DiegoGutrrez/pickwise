import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIntent } from '../../app/environment';
import type { AppState } from '../../../shared/contract';
import { CardChoice, SettingRow } from './controls';

export function DisplaySection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const { badgeStyle, rowsPerList, counterSort } = state.settings.display;
  return (
    <>
      <p className="st-lead">{t('settings.display.lead')}</p>
      <CardChoice
        legend={t('settings.display.badges')}
        value={badgeStyle}
        onChange={(value) => intent('updateSettings', { display: { badgeStyle: value } })}
        options={[
          {
            value: 'words',
            title: t('settings.display.words'),
            description: t('settings.display.wordsDesc'),
            preview: t('settings.display.wordsPreview'),
          },
          {
            value: 'icons',
            title: t('settings.display.icons'),
            description: t('settings.display.iconsDesc'),
            preview: t('settings.display.iconsPreview'),
          },
        ]}
      />
      <SettingRow title={t('settings.display.rows')} description={t('settings.display.rowsDesc')}>
        {/* Keyed by the value, so a change from the header buttons restarts the draft. */}
        <RowsInput
          key={rowsPerList}
          value={rowsPerList}
          label={t('settings.display.rows')}
          onCommit={(rows) => intent('updateSettings', { display: { rowsPerList: rows } })}
        />
      </SettingRow>
      <CardChoice
        legend={t('settings.display.sort')}
        value={counterSort}
        onChange={(value) => intent('updateSettings', { display: { counterSort: value } })}
        options={[
          {
            value: 'winRate',
            title: t('settings.display.winRate'),
            description: t('settings.display.winRateDesc'),
            preview: t('settings.display.winRatePreview'),
          },
          {
            value: 'realCounter',
            title: t('settings.display.realCounter'),
            description: t('settings.display.realCounterDesc'),
            preview: t('settings.display.realCounterPreview'),
          },
        ]}
      />
    </>
  );
}

/** Sends on blur or Enter, so typing "12" never sends the "1" on the way. */
function RowsInput({
  value,
  label,
  onCommit,
}: {
  value: number;
  label: string;
  onCommit: (rows: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const typed = Math.round(Number(draft));
    const rows = draft.trim() && Number.isFinite(typed) ? Math.min(25, Math.max(3, typed)) : value;
    setDraft(String(rows));
    if (rows !== value) onCommit(rows);
  };
  return (
    <input
      className="st-rows"
      type="number"
      min={3}
      max={25}
      step={1}
      aria-label={label}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}

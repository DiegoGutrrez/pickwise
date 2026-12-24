import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { NoteInput } from '../../components/NoteInput';
import { GameIcon } from '../../components/icons';
import type { AppState } from '../../../shared/contract';
import { Placeholder } from './controls';
import { CrossIcon } from './ListsSection';

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** Every matchup note: search, edit inline, delete. */
export function NotesSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const game = useGameData();
  const [query, setQuery] = useState('');
  const notes = state.notes;
  const wanted = query.trim().toLowerCase();
  const rows = (notes ?? []).map((note) => {
    const vs = game.championName(note.vsChampionId);
    const me = note.myChampionId === null ? null : game.championName(note.myChampionId);
    return {
      note,
      me,
      title: me ? t('settings.notes.title', { me, vs }) : t('settings.notes.anyTitle', { vs }),
    };
  });
  const shown = rows.filter(
    (row) => !wanted || `${row.title} ${row.note.text}`.toLowerCase().includes(wanted),
  );
  return (
    <>
      <p className="st-lead">{t('settings.notes.lead')}</p>
      {!notes ? (
        <Placeholder label={t('settings.loading')} />
      ) : notes.length === 0 ? (
        <p className="st-none">{t('settings.notes.empty')}</p>
      ) : (
        <>
          <div className="st-tools">
            <div className="st-finder">
              <input
                type="search"
                value={query}
                placeholder={t('settings.notes.search')}
                aria-label={t('settings.notes.searchAria')}
                autoComplete="off"
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <span className="st-muted" role="status">
              {wanted
                ? t('settings.notes.filtered', { shown: shown.length, total: notes.length })
                : t('settings.notes.count', { count: notes.length })}
            </span>
          </div>
          {shown.map(({ note, me, title }) => (
            <div key={`${note.myChampionId}|${note.vsChampionId}`} className="st-mnote">
              <span className="st-faces">
                {note.myChampionId !== null && <GameIcon src={game.championIcon(note.myChampionId)} />}
                <GameIcon src={game.championIcon(note.vsChampionId)} />
              </span>
              <span className="st-mu">
                <b>{title}</b>
                <small>
                  {me ? t('settings.notes.youAs', { name: me }) : t('settings.notes.anyChampion')}
                </small>
              </span>
              <NoteInput
                saveOnCommit
                myChampionId={note.myChampionId}
                vsChampionId={note.vsChampionId}
                value={note.text}
                label={t('settings.notes.noteFor', { title })}
                placeholder={t('settings.notes.placeholder')}
              />
              <span className="st-when">{DAY.format(new Date(note.updatedAt))}</span>
              <button
                type="button"
                className="st-x"
                aria-label={t('settings.notes.delete', { title })}
                onClick={() =>
                  intent('deleteNote', {
                    myChampionId: note.myChampionId,
                    vsChampionId: note.vsChampionId,
                  })
                }
              >
                <CrossIcon />
              </button>
            </div>
          ))}
          {shown.length === 0 && <p className="st-none">{t('settings.notes.noMatch')}</p>}
        </>
      )}
    </>
  );
}

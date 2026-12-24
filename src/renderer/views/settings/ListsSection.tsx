import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { GameIcon } from '../../components/icons';
import type { PersonalListsView, AppState } from '../../../shared/contract';
import { membershipOf } from '../champ-select/ListMenu';
import { Placeholder, SettingRow, Switch } from './controls';

const LISTS = ['favorite', 'penalized', 'hidden'] as const;
const MAX_RESULTS = 6;
const TONE = { favorite: 'k-fav', penalized: 'k-pen', hidden: '' } as const;

/** Only letters and digits count, so "kaisa" finds Kai'Sa and "drmundo" Dr. Mundo. */
const fold = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The three personal lists (D-012, D-086): a champion sits in one at most. */
export function ListsSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const lists = state.personalLists ?? state.champSelect?.lists;
  return (
    <>
      <p className="st-lead">{t('settings.lists.lead')}</p>
      {lists ? (
        <>
          <Finder lists={lists} />
          <Columns lists={lists} />
        </>
      ) : (
        <Placeholder label={t('settings.loading')} />
      )}
      <SettingRow title={t('settings.lists.showHidden')} description={t('settings.lists.showHiddenDesc')}>
        <Switch
          label={t('settings.lists.showHidden')}
          checked={state.settings.display.showHidden}
          onChange={(value) => intent('updateSettings', { display: { showHidden: value } })}
        />
      </SettingRow>
    </>
  );
}

function Finder({ lists }: { lists: PersonalListsView }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const game = useGameData();
  const [query, setQuery] = useState('');
  const typed = query.trim() !== '';
  const wanted = fold(query);
  const hits = wanted
    ? (game.bundle?.champions ?? [])
        .filter((champion) => fold(champion.name).includes(wanted))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, MAX_RESULTS)
    : [];
  const actions = {
    favorite: t('settings.lists.addFavorite'),
    penalized: t('settings.lists.addPenalized'),
    hidden: t('settings.lists.addHidden'),
  };
  return (
    <div
      className="st-finder"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setQuery('');
      }}
    >
      <input
        type="search"
        value={query}
        placeholder={t('settings.lists.search')}
        aria-label={t('settings.lists.searchAria')}
        autoComplete="off"
        onChange={(event) => setQuery(event.target.value)}
      />
      {typed && (
        <ul className="st-results">
          {hits.map((champion) => {
            const current = membershipOf(lists, champion.id);
            return (
              <li key={champion.id}>
                <GameIcon src={champion.icon} />
                <span>
                  <b>{champion.name}</b>
                  {current && <small>{t(`settings.lists.inList.${current}`)}</small>}
                </span>
                <span className="st-acts">
                  {LISTS.map((list) => (
                    <button
                      key={list}
                      type="button"
                      data-list={list}
                      className={TONE[list]}
                      disabled={current === list}
                      aria-label={t('settings.lists.addAria', { action: actions[list], name: champion.name })}
                      onClick={() => {
                        intent('setChampionList', { championId: champion.id, list });
                        setQuery('');
                      }}
                    >
                      {actions[list]}
                    </button>
                  ))}
                </span>
              </li>
            );
          })}
          {hits.length === 0 && <li className="st-none">{t('settings.lists.noMatch', { query })}</li>}
        </ul>
      )}
    </div>
  );
}

function Columns({ lists }: { lists: PersonalListsView }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const game = useGameData();
  return (
    <div className="st-lists">
      {LISTS.map((list) => (
        <div key={list} data-list={list}>
          <h3>
            <span className={TONE[list]}>{t(`settings.lists.title.${list}`)}</span>
            <span className="st-muted">{lists[list].length}</span>
          </h3>
          <p>{t(`settings.lists.desc.${list}`)}</p>
          {lists[list].map((id) => (
            <div key={id} className="st-champ">
              <GameIcon src={game.championIcon(id)} />
              <span>{game.championName(id)}</span>
              <button
                type="button"
                className="st-x"
                aria-label={t('settings.lists.remove', { name: game.championName(id) })}
                onClick={() => intent('setChampionList', { championId: id, list: null })}
              >
                <CrossIcon />
              </button>
            </div>
          ))}
          {lists[list].length === 0 && <p className="st-none">{t(`settings.lists.empty.${list}`)}</p>}
        </div>
      ))}
    </div>
  );
}

export function CrossIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

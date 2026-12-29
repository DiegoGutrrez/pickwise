/* The in-game view (in-game-design.md), a port of prototype/in-game-v3.html (layout D · Slots). */
import { useTranslation } from 'react-i18next';
import type { AppState, InGameView as View } from '../../../shared/contract';
import { Board } from './Board';
import { Plan } from './Plan';
import { ThisGame } from './ThisGame';
import './in-game.css';

export function InGameView({ state, view }: { state: AppState; view: View }) {
  const { t } = useTranslation();
  return (
    <main className={`ig${view.paused ? ' is-lost' : ''}`}>
      <section className="ig-plan" aria-label={t('inGame.planLabel')}>
        <Plan view={view} filters={state.filters} />
      </section>
      <section className="ig-band" aria-label={t('inGame.boardLabel')}>
        <Board board={view.board} />
      </section>
      <aside className="ig-game" aria-label={t('inGame.gameLabel')}>
        <ThisGame state={state} view={view} />
      </aside>
    </main>
  );
}

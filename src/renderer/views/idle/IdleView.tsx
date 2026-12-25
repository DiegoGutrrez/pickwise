/**
 * The idle view (D-042): my account on the left (LP, modes, positions, stats, last games), the data on the
 * right. It draws `state.idle`; a block with nothing to show says when it will fill.
 */
import { useTranslation } from 'react-i18next';
import type { AppState } from '../../../shared/contract';
import { DataColumn } from './DataColumn';
import { RecentGames } from './RecentGames';
import { Standing } from './Standing';
import { Stats } from './Stats';
import './idle.css';

export function IdleView({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const idle = state.idle;
  // No model yet: the first state of a champ select, or main still starting.
  if (!idle) return <main className="idle" />;
  const scope = { mode: idle.modes.mode, role: idle.positions.role };
  return (
    <main className="idle">
      <section className="idle-col idle-you scroll-thin" aria-label={t('idle.label')}>
        <Standing idle={idle} />
        <Stats stats={idle.stats} scope={scope} />
        <RecentGames recent={idle.recent} scope={scope} sync={idle.gamesSync} />
      </section>
      <DataColumn state={state} idle={idle} scope={scope} />
    </main>
  );
}

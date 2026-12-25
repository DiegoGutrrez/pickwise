/** Pieces the blocks of the idle view share: icons, win rates and what the headings say they are about. */
import { Trans, useTranslation } from 'react-i18next';
import type { IdleView } from '../../../shared/contract';
import { useGameData } from '../../app/environment';
import { GameIcon, PositionIcon } from '../../components/icons';
import { formatRate, tone } from '../../lib/format';

/** The game mode and the position the blocks of the view are about. */
export interface IdleScope {
  mode: IdleView['modes']['mode'];
  role: IdleView['positions']['role'];
}

/** Their names inside a sentence, each empty when it leaves nothing out: "Flex" and "support". */
export function useScopeNames({ mode, role }: IdleScope) {
  const { t } = useTranslation();
  const names = {
    mode: mode === 'all' ? '' : t(`idle.modes.${mode}`),
    role: role === 'ALL' ? '' : t(`role.${role}`).toLowerCase(),
  };
  return { ...names, scope: [names.mode, names.role].filter(Boolean).join(' ') };
}

/** "Your Flex support stats", with the mode marked. Spaces left by an empty name collapse. */
export function ScopeTitle({
  scope,
  text,
  count,
}: {
  scope: IdleScope;
  text:
    | 'idle.stats.title'
    | 'idle.recent.title'
    | 'idle.recent.titleEmpty'
    | 'idle.champions.title'
    | 'idle.matchups.title';
  count?: number;
}) {
  const { mode, role } = useScopeNames(scope);
  return (
    <span>
      <Trans
        i18nKey={text}
        count={count}
        values={{ mode, role }}
        components={{ mode: <span className="idle-mode" /> }}
      />
    </span>
  );
}

export function RoleIcon({ role }: { role: IdleScope['role'] }) {
  return role === 'ALL' ? <LineIcon name="user" /> : <PositionIcon role={role} />;
}

export function WinRate({ games, wins }: { games: number; wins: number }) {
  const { t } = useTranslation();
  if (games === 0) return <span className="wr none">{t('idle.recent.noLp')}</span>;
  const rate = (100 * wins) / games;
  return (
    <span className={`wr ${tone(rate)}`}>
      {formatRate(rate)}
      <small>{t('format.percentSign')}</small>
    </span>
  );
}

export function ChampionIcon({ id, title }: { id: number; title?: string }) {
  const game = useGameData();
  const name = game.championName(id);
  return <GameIcon src={game.championIcon(id)} alt={name} title={title ?? name} />;
}

/** Line icons on a 24 grid, after Lucide (ISC), as in the prototype. */
const PATHS = {
  chart: 'M3 3v16a2 2 0 0 0 2 2h16 M19 9l-5 5-4-4-3 3',
  history: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8 M3 3v5h5 M12 7v5l4 2',
  trend: 'M22 7l-8.5 8.5-5-5L2 17 M16 7h6v6',
  down: 'M22 17l-8.5-8.5-5 5L2 7 M16 17h6v-6',
  swords:
    'M14.5 17.5 3 6V3h3l11.5 11.5 M13 19l6-6 M16 16l4 4 M19 21l2-2 M14.5 6.5 18 3h3v3l-3.5 3.5 M5 14l4 4 M7 17l-3 3 M3 19l2 2',
  modes: 'M4 6h16 M4 12h16 M4 18h10',
  user: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0 -8 0 M4 21a8 8 0 0 1 16 0',
  up: 'M5 12l7-7 7 7 M12 19V5',
  arrowDown: 'M12 5v14 M19 12l-7 7-7-7',
};

export function LineIcon({ name, className = 'idle-hi' }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

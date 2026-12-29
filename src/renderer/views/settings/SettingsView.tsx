import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppState } from '../../../shared/contract';
import { DisplaySection } from './DisplaySection';
import { FiltersSection } from './FiltersSection';
import { ListsSection } from './ListsSection';
import { NotesSection } from './NotesSection';
import {
  AboutSection,
  BuildSection,
  ExperimentalSection,
  LanguageSection,
  SoundsSection,
  WindowSection,
} from './OtherSections';
import { SectionIcon } from './SectionIcon';
import { SourcesSection } from './SourcesSection';
import { ThresholdsSection } from './ThresholdsSection';
import './settings.css';

const SECTIONS = [
  'sources',
  'filters',
  'lists',
  'notes',
  'thresholds',
  'display',
  'build',
  'sounds',
  'experimental',
  'window',
  'language',
  'about',
] as const;
export type SectionId = (typeof SECTIONS)[number];

/** A section counts as current once its top is this close to the top of the column. */
const SPY_OFFSET = 80;

/**
 * The settings view (D-046): a section index that follows the scroll, and the sections with one line per
 * setting. Changes apply at once through intents; there is no save button.
 */
export function SettingsView({ state, onBack }: { state: AppState; onBack: () => void }) {
  const { t } = useTranslation();
  const content = useRef<HTMLDivElement>(null);
  const sections = useRef(new Map<SectionId, HTMLElement>());
  const [current, setCurrent] = useState<SectionId>('sources');
  // Where a click left the column: the clicked section stays marked until it scrolls elsewhere. The
  // last sections are too short to reach the top, so the position alone would mark another one.
  const pinned = useRef<number | null>(null);

  const body: Record<SectionId, ReactNode> = {
    sources: <SourcesSection state={state} />,
    filters: <FiltersSection state={state} />,
    lists: <ListsSection state={state} />,
    notes: <NotesSection state={state} />,
    thresholds: <ThresholdsSection state={state} />,
    display: <DisplaySection state={state} />,
    build: <BuildSection state={state} />,
    sounds: <SoundsSection state={state} />,
    experimental: <ExperimentalSection state={state} />,
    window: <WindowSection state={state} />,
    language: <LanguageSection />,
    about: <AboutSection state={state} />,
  };

  const spy = () => {
    const box = content.current;
    if (!box || box.scrollTop === pinned.current) return;
    pinned.current = null;
    let next: SectionId = SECTIONS[0];
    for (const id of SECTIONS) {
      const top = sections.current.get(id)?.offsetTop ?? 0;
      if (top - box.scrollTop <= SPY_OFFSET) next = id;
    }
    if (box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 4) next = 'about';
    setCurrent(next);
  };

  // Scroll only the content column, never the window.
  const goTo = (id: SectionId) => {
    const box = content.current;
    if (box) {
      box.scrollTop = (sections.current.get(id)?.offsetTop ?? 0) - 8;
      pinned.current = box.scrollTop;
    }
    setCurrent(id);
  };

  return (
    <main className="st-board">
      <nav className="st-nav" aria-label={t('settings.sectionsAria')}>
        <button type="button" className="st-back" onClick={onBack}>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
            <path d="M10 3.5 5.5 8l4.5 4.5" />
          </svg>
          {t('settings.back')}
        </button>
        {SECTIONS.map((id) => (
          <button
            key={id}
            type="button"
            className="st-link"
            aria-current={current === id ? 'true' : undefined}
            onClick={() => goTo(id)}
          >
            <SectionIcon section={id} />
            {t(`settings.section.${id}`)}
          </button>
        ))}
        <p>{t('settings.saved')}</p>
      </nav>
      <div className="st-content scroll-thin" ref={content} onScroll={spy}>
        <h1>{t('settings.title')}</h1>
        <p className="st-lead">{t('settings.intro')}</p>
        {SECTIONS.map((id) => (
          <section
            key={id}
            id={`settings-${id}`}
            className="st-sec"
            aria-labelledby={`h-${id}`}
            ref={(element) => {
              if (element) sections.current.set(id, element);
            }}
          >
            <h2 id={`h-${id}`}>
              <SectionIcon section={id} />
              {t(`settings.section.${id}`)}
            </h2>
            {body[id]}
          </section>
        ))}
      </div>
    </main>
  );
}

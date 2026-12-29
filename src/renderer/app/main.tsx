import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initI18n } from './i18n';
import { connectStore } from './store';
import { UpdateWindow } from './UpdateWindow';
import './styles.css';

initI18n();
connectStore(window.pickwise);

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    {/* The same page in both windows: main opens the small one with this hash (D-164). */}
    {location.hash === '#update' ? (
      <UpdateWindow bridge={window.pickwise} />
    ) : (
      <App bridge={window.pickwise} />
    )}
  </StrictMode>,
);

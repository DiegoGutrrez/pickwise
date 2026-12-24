import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initI18n } from './i18n';
import { connectStore } from './store';
import './styles.css';

initI18n();
connectStore(window.pickwise);

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <App bridge={window.pickwise} />
  </StrictMode>,
);

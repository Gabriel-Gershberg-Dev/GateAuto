import '@fontsource-variable/rubik';
import 'leaflet/dist/leaflet.css';
import './app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startFirebase } from './firebase';
import { Guard } from './Guard';
import i18n from './i18n';
import { applyTheme } from './theme';

applyTheme();
// An older page asks for files that a newer version replaced. Load the new page, but never in a loop.
addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('gateauto.reloaded'));
  if (Date.now() - last < 30_000) return;
  sessionStorage.setItem('gateauto.reloaded', String(Date.now()));
  location.reload();
});
const root = createRoot(document.getElementById('root')!);
startFirebase()
  .then(() => root.render(<StrictMode><Guard><App /></Guard></StrictMode>))
  .catch(() =>
    root.render(
      <main className="splash">
        <p>{i18n.t(navigator.onLine ? 'web.failed' : 'web.offline')}</p>
        <button type="button" className="btn main" onClick={() => location.reload()}>{i18n.t('web.retry')}</button>
      </main>,
    ),
  );

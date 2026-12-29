import '@fontsource-variable/rubik';
import 'leaflet/dist/leaflet.css';
import './app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startFirebase } from './firebase';
import i18n from './i18n';
import { applyTheme } from './theme';

applyTheme();
const root = createRoot(document.getElementById('root')!);
startFirebase()
  .then(() => root.render(<StrictMode><App /></StrictMode>))
  .catch(() =>
    root.render(
      <main className="splash">
        <p>{i18n.t(navigator.onLine ? 'web.failed' : 'web.offline')}</p>
        <button type="button" className="btn main" onClick={() => location.reload()}>{i18n.t('web.retry')}</button>
      </main>,
    ),
  );

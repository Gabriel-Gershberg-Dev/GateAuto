import { lazy, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Guard } from './Guard';
import { Barrier } from './icons';
import { useRoute } from './router';
import { Gates } from './screens/Gates';
import { GateDetails } from './screens/GateDetails';
import { Link } from './screens/Link';
import { Log } from './screens/Log';
import { Settings } from './screens/Settings';
import { Share } from './screens/Share';
import { SignIn } from './screens/SignIn';
import { Systems } from './screens/Systems';
import { SessionProvider, useMe } from './session';
import { Button, DialogProvider } from './ui';
import { useWide } from './useWide';

const Overview = lazy(() => import('./screens/Overview'));

export const App = () => (
  <DialogProvider>
    <Root />
  </DialogProvider>
);

function Root() {
  const { t } = useTranslation();
  const me = useMe();
  if (me === undefined) return <Splash />;
  if (me === null) return <SignIn />;
  return (
    <SessionProvider
      key={me.uid}
      me={me}
      loading={(error, retry) =>
        error ? (
          <main className="splash">
            <Barrier size={44} />
            <h1>{t('web.loadFailed')}</h1>
            <p>{error}</p>
            <Button onClick={retry}>{t('web.retry')}</Button>
          </main>
        ) : (
          <Splash text={t('web.loading')} />
        )
      }
    >
      <Main />
    </SessionProvider>
  );
}

const Splash = ({ text }: { text?: string }) => (
  <main className="splash" aria-busy="true"><Barrier size={44} waves /><p role="status">{text}</p></main>
);

function Main() {
  const { name, arg } = useRoute();
  const wide = useWide();
  useEffect(() => { if (!wide) scrollTo(0, 0); }, [name, arg, wide]);
  const sub =
    name === 'gate' ? <GateDetails key={arg} id={arg} />
    : name === 'share' ? <Share key={arg} arg={arg} />
    : name === 'systems' ? <Systems />
    : name === 'link' ? <Link />
    : name === 'settings' ? <Settings />
    : name === 'log' ? <Log />
    : null;
  if (!wide) return <main className="phone">{sub ?? <Gates />}</main>;
  return (
    <div className="wide">
      <aside><Gates current={name === 'gate' ? arg : undefined} /></aside>
      <main>{sub ?? <Guard><Suspense fallback={null}><Overview /></Suspense></Guard>}</main>
    </div>
  );
}

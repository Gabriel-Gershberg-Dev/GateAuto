import {
  createUserWithEmailAndPassword, GoogleAuthProvider, sendPasswordResetEmail, signInAnonymously,
  signInWithEmailAndPassword, signInWithPopup, updateProfile,
} from 'firebase/auth';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { errText, wasCancelled } from '../api';
import { auth } from '../firebase';
import { langChoice, setLang, type LangChoice } from '../i18n';
import { Barrier, GoogleMark, Icon } from '../icons';
import { Button } from '../ui';

type Busy = 'email' | 'google' | 'guest' | null;

export function SignIn() {
  const { t } = useTranslation();
  const [create, setCreate] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const run = async (kind: Busy, work: () => Promise<unknown>) => {
    setBusy(kind);
    setError('');
    setNote('');
    try {
      await work();
    } catch (e) {
      if (!wasCancelled(e)) setError(errText(e));
    } finally {
      setBusy(null);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (create && !name.trim()) return setError(t('auth.enterName'));
    if (!email.trim() || !password) return setError(t('auth.enterEmailPassword'));
    void run('email', async () => {
      if (!create) return signInWithEmailAndPassword(auth, email.trim(), password);
      const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(user, { displayName: name.trim() }).catch(() => undefined);
      // The server reads the name from the token when it makes an invite.
      return user.getIdToken(true).catch(() => undefined);
    });
  };
  const reset = () => {
    if (!email.trim()) return setError(t('auth.errInvalidEmail'));
    void run('email', async () => {
      await sendPasswordResetEmail(auth, email.trim()).catch((e) => {
        // Never say whether an address has an account.
        if (e?.code !== 'auth/user-not-found') throw e;
      });
      setNote(t('web.resetSent'));
    });
  };

  return (
    <main className="signin">
      <div className="signin-hero">
        <Rings />
        <span className="hero-tile big"><Barrier size={40} waves /></span>
        <p className="brand">GateAuto</p>
      </div>
      <div className="signin-card">
        <h1>{t(create ? 'auth.createTitle' : 'auth.welcomeBack')}</h1>
        <p className="muted">{t('auth.lede')}</p>
        <form onSubmit={submit} noValidate>
          {create && (
            <label className="field"><span>{t('auth.yourName')}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} dir="auto" /></label>
          )}
          <label className="field"><span>{t('common.email')}</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" dir="ltr" /></label>
          <label className="field"><span>{t('common.password')}</span>
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" dir="ltr"
              autoComplete={create ? 'new-password' : 'current-password'} placeholder={create ? t('auth.passwordMin') : undefined} /></label>
          {error && <p className="error" role="alert">{error}</p>}
          {note && <p className="ok-text" role="status">{note}</p>}
          <Button type="submit" busy={busy === 'email'} disabled={busy !== null}>{t(create ? 'auth.createAccount' : 'auth.signIn')}</Button>
        </form>
        <div className="signin-links">
          <button type="button" className="textlink" onClick={() => { setCreate(!create); setError(''); }}>{t(create ? 'auth.haveAccount' : 'auth.newHere')}</button>
          {!create && <button type="button" className="textlink" onClick={reset}>{t('web.resetPassword')}</button>}
        </div>
        <hr />
        <Button kind="quiet" busy={busy === 'google'} disabled={busy !== null} onClick={() => run('google', () => signInWithPopup(auth, new GoogleAuthProvider()))}>
          <GoogleMark />{t('auth.continueGoogle')}
        </Button>
        <Button kind="quiet" busy={busy === 'guest'} disabled={busy !== null} onClick={() => run('guest', () => signInAnonymously(auth))}>{t('auth.continueGuest')}</Button>
        <p className="small muted">{t('auth.footnote')}</p>
        <LangSelect />
      </div>
    </main>
  );
}

export function LangSelect() {
  const { t } = useTranslation();
  const [value, setValue] = useState(langChoice);
  return (
    <label className="lang"><Icon name="globe" size={18} /><span className="sr">{t('lang.title')}</span>
      <select value={value} onChange={(e) => { const v = e.target.value as LangChoice; setValue(v); setLang(v); }}>
        <option value="device">{t('lang.device')}</option>
        <option value="en">English</option>
        <option value="he">עברית</option>
        <option value="ru">Русский</option>
      </select>
    </label>
  );
}

export const Rings = ({ className = 'rings' }: { className?: string }) => (
  <svg className={className} width="420" height="420" viewBox="0 0 420 420" fill="none" stroke="currentColor" aria-hidden="true">
    <circle cx="210" cy="210" r="70" /><circle cx="210" cy="210" r="108" opacity=".8" />
    <circle cx="210" cy="210" r="146" opacity=".6" /><circle cx="210" cy="210" r="184" opacity=".45" />
  </svg>
);

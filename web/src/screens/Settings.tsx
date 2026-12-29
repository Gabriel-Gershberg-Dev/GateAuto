import { EmailAuthProvider, GoogleAuthProvider, linkWithCredential, linkWithPopup, reload, sendEmailVerification, signOut, updateProfile } from 'firebase/auth';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { call, errText, wasCancelled } from '../api';
import { auth } from '../firebase';
import { GoogleMark, Icon } from '../icons';
import { go } from '../router';
import { useSession } from '../session';
import { setTheme, themeChoice, type ThemeChoice } from '../theme';
import { Button, LockedSwitch, Row, Screen, Segments, useDialogs } from '../ui';
import { LangSelect } from './SignIn';

export function Settings() {
  const { t } = useTranslation();
  const { me, vault, setVault } = useSession();
  const { ask, attempt, toast } = useDialogs();
  const [theme, pickTheme] = useState<ThemeChoice>(themeChoice);
  const google = me.user.providerData.some((p) => p.providerId === 'google.com');

  const editName = async () => {
    const name = await ask({ title: t('account.editNameTitle'), body: t('account.editNameMsg'), ok: t('common.save'), cancel: t('common.cancel'), input: { label: t('common.name'), value: me.name, maxLength: 80 } });
    if (!name) return;
    const ok = await attempt(async () => {
      await updateProfile(me.user, { displayName: name });
      await me.user.getIdToken(true);
      return true;
    });
    if (ok) toast(t('account.nameSaved'));
  };
  const verify = async () => {
    const sent = await attempt(async () => {
      // They may have opened the link already, in another tab or on the phone.
      await reload(me.user);
      if (me.user.emailVerified) {
        await me.user.getIdToken(true);
        // Loaded with the new token, so invites to this address show up.
        setVault(await call('vault', {}));
        return false;
      }
      await sendEmailVerification(me.user);
      return true;
    });
    if (sent !== undefined) toast(t(sent ? 'web.verifySent' : 'web.verified'));
  };
  const leave = async () => {
    const yes = await ask({
      title: t(me.guest ? 'web.guestTitle' : 'account.signOutTitle'), body: t(me.guest ? 'web.guestSignOut' : 'account.signOutMsg'),
      ok: t('common.signOut'), cancel: t('common.staySignedIn'), danger: true,
    });
    if (yes === null) return;
    await attempt(() => signOut(auth));
    location.replace('#/');
  };
  const restore = async () => {
    const v = await attempt(() => call('restoreHidden', {}));
    if (v) { setVault(v); toast(t('common.done')); }
  };

  return (
    <Screen title={t('nav.settings')}>
      <div className="stack">
        <div className="card">
          <Row icon="user" title={me.guest ? t('account.guest') : me.name || me.email || t('account.signedIn')}
            detail={me.guest ? t('account.guestDetail') : [me.email, google ? t('common.google') : null].filter(Boolean).join(' · ')} />
          {!me.guest && <Row icon="edit" title={t('account.editName')} detail={t('account.editNameDetail')} onClick={() => void editName()} />}
          {!me.guest && me.email && !me.verified && <Row icon="mail" title={t('web.verify')} detail={t('web.verifyDetail')} onClick={() => void verify()} />}
        </div>
        {me.guest && <Upgrade />}
        <div className="card">
          <Row icon="link" title={t('settings.gateSystems')} detail={t('settings.gateSystemsDetail')} onClick={() => go('/systems')} />
          <Row icon="target" title={t('autoOpen.title')} detail={t('web.autoOnly')} end={<LockedSwitch on={vault.gates.some((g) => g.enabled)} label={`${t('autoOpen.title')}, ${t('web.autoOnly')}`} />} />
          <Row icon="log" title={t('nav.log')} detail={t('web.logDetail')} onClick={() => go('/log')} />
          {vault.hidden > 0 && <Row icon="refresh" title={t('web.restore', { count: vault.hidden })} detail={t('web.restoreDetail')} onClick={() => void restore()} />}
        </div>
        <div className="card pad stack tight">
          <h2>{t('appearance.title')}</h2>
          <Segments label={t('appearance.title')} value={theme} onChange={(v) => { pickTheme(v); setTheme(v); }}
            options={[['system', t('appearance.system')], ['light', t('appearance.light')], ['dark', t('appearance.dark')]]} />
          <h2>{t('lang.title')}</h2>
          <LangSelect />
        </div>
        <div className="card"><Row icon="out" danger title={t('common.signOut')} onClick={() => void leave()} /></div>
      </div>
    </Screen>
  );
}

/** Turns a guest into a real account. The account id, and so the gates, stay the same. */
function Upgrade() {
  const { t } = useTranslation();
  const { me } = useSession();
  const { toast } = useDialogs();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'email' | 'google' | null>(null);
  const [error, setError] = useState('');
  const run = async (kind: 'email' | 'google', work: () => Promise<unknown>) => {
    setBusy(kind);
    setError('');
    try {
      await work();
      toast(t('account.upgradedOk'));
      // The new token says that this is no longer a guest.
      await me.user.getIdToken(true);
    } catch (e) {
      if (!wasCancelled(e)) setError(errText(e));
    } finally {
      setBusy(null);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return setError(t('auth.enterEmailPassword'));
    void run('email', () => linkWithCredential(me.user, EmailAuthProvider.credential(email.trim(), password)));
  };
  return (
    <div className="card pad">
      <h2>{t('account.upgrade')}</h2>
      <p className="muted">{t('account.upgradeGuestMsg')}</p>
      <form onSubmit={submit} noValidate>
        <label className="field"><span>{t('common.email')}</span><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" /></label>
        <label className="field"><span>{t('common.password')}</span><input type="password" autoComplete="new-password" placeholder={t('auth.passwordMin')} value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <Button type="submit" busy={busy === 'email'} disabled={busy !== null}><Icon name="mail" size={18} />{t('account.linkEmail')}</Button>
      </form>
      <Button kind="quiet" busy={busy === 'google'} disabled={busy !== null} onClick={() => void run('google', () => linkWithPopup(me.user, new GoogleAuthProvider()))}><GoogleMark />{t('auth.continueGoogle')}</Button>
    </div>
  );
}

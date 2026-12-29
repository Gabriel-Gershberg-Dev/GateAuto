import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { call, type Invite } from '../api';
import { gateName, useSession } from '../session';
import { Button, Row, Screen, useDialogs } from '../ui';

export function Share({ arg }: { arg: string }) {
  const { t } = useTranslation();
  const { vault, me } = useSession();
  const { ask, attempt, toast } = useDialogs();
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<'code' | 'email' | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);

  const gates = useMemo(() => {
    // A gate that someone shared with you is theirs to share.
    let ids: unknown = [];
    try { ids = JSON.parse(arg); } catch { /* A broken link shows no gates. */ }
    return Array.isArray(ids) ? vault.gates.filter((g) => ids.includes(g.id) && g.origin === 'linked') : [];
  }, [arg, vault.gates]);
  const deviceKey = gates.map((g) => g.deviceId).join('\n');
  const load = useCallback(async () => {
    if (!deviceKey) return;
    const res = await attempt(() => call('inviteList', { deviceIds: deviceKey.split('\n') }));
    if (res) setInvites(res.invites);
  }, [attempt, deviceKey]);
  useEffect(() => void load(), [load]);

  const create = async (email?: string) => {
    setBusy(email ? 'email' : 'code');
    const res = await attempt(() => call('inviteCreate', { gateIds: gates.map((g) => g.id), email }));
    setBusy(null);
    if (res) { setCode(res.code); void load(); }
  };
  const byEmail = async () => {
    const email = await ask({ title: t('share.emailTitle'), body: t('share.emailMsg'), ok: t('share.createInvite'), cancel: t('common.cancel'), input: { label: t('common.email'), placeholder: t('share.friendEmail'), type: 'email', maxLength: 320 } });
    if (email) await create(email);
  };
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast(t('common.copied')); } catch { toast(text); }
  };
  const revoke = async (i: Invite) => {
    const yes = await ask({ title: t('share.revokeTitle'), body: t('share.revokeMsg'), ok: t('common.revoke'), cancel: t('common.keep'), danger: true });
    if (yes === null) return;
    await attempt(() => call('inviteRevoke', { code: i.code }));
    if (code === i.code) setCode(null);
    void load();
  };
  const many = gates.length > 1;
  const canSend = Boolean(navigator.share);

  if (gates.length === 0 || me.guest) {
    return <Screen title={t('share.title')}><p className="muted pad">{t(me.guest ? 'share.needsAccountMsg' : 'share.errSelect')}</p></Screen>;
  }
  return (
    <Screen title={many ? t('share.manyTitle', { count: gates.length }) : t('share.title')}>
      <div className="stack">
        <div className="card pad">
          <p className="chips">{gates.map((g) => <span key={g.id} className="chip" dir="auto">{gateName(g)}</span>)}</p>
          <p className="muted">{t(many ? 'share.bodyMany' : 'share.bodyOne')}</p>
          {code && (
            <div className="code-box" role="status">
              <span className="small">{t('share.inviteCode')}</span>
              <strong dir="ltr">{code}</strong>
              <div className="code-actions">
                <Button icon="copy" onClick={() => void copy(code)}>{t('share.copyCode')}</Button>
                {canSend && <Button kind="quiet" icon="share" onClick={() => void navigator.share({ text: `${t('web.shareText', { code })}\n${location.origin}` }).catch(() => undefined)}>{t('gates.shareAction')}</Button>}
              </div>
            </div>
          )}
          <div className="stack tight">
            <Button kind={code ? 'quiet' : 'main'} busy={busy === 'code'} disabled={busy !== null} onClick={() => void create()}>{t('share.createCode')}</Button>
            <Button kind="quiet" icon="mail" busy={busy === 'email'} disabled={busy !== null} onClick={() => void byEmail()}>{t('share.sendEmail')}</Button>
          </div>
        </div>
        {invites.length > 0 && (
          <div className="section">
            <div className="section-head"><h2>{t('share.invitesFor')}</h2></div>
            <div className="card">
              {invites.map((i) => (
                <Row key={i.code} title={i.code} detail={[t(`share.status_${i.status}`), i.toEmail].filter(Boolean).join(' · ')}
                  end={<button type="button" className="textlink danger-text" aria-label={`${t('common.revoke')} ${i.code}`} onClick={() => void revoke(i)}>{t('common.revoke')}</button>} />
              ))}
            </div>
          </div>
        )}
      </div>
    </Screen>
  );
}

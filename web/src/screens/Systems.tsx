import { useTranslation } from 'react-i18next';
import { call, type WebSystem } from '../api';
import { go } from '../router';
import { useSession } from '../session';
import { Button, Row, Screen, useDialogs } from '../ui';
import { useAcceptInvite } from './actions';

export function Systems() {
  const { t } = useTranslation();
  const { vault, setVault, me } = useSession();
  const { ask, attempt } = useDialogs();
  const accept = useAcceptInvite();
  const unlink = async (s: WebSystem) => {
    if (s.source === 'phone') return void ask({ title: t('web.phoneSystemTitle'), body: t('web.phoneSystemMsg'), ok: t('common.gotIt') });
    const yes = await ask({ title: t('systems.unlinkTitle'), body: t('systems.unlinkMsg'), ok: t('systems.unlink'), cancel: t('settings.keepLinked'), danger: true });
    if (yes === null) return;
    const v = await attempt(() => call('unlink', { systemId: s.id }));
    if (v) setVault(v);
  };
  const linked = vault.systems.length > 0;
  return (
    <Screen title={t('nav.gateSystems')}>
      <div className="stack">
        {linked ? (
          <div className="card">
            {vault.systems.map((s) => (
              <Row key={s.id} icon={s.origin === 'shared' ? 'user' : 'link'} title={s.label}
                detail={t(s.origin === 'shared' ? 'systems.fromInvite' : s.source === 'phone' ? 'web.phoneSystemTitle' : 'systems.scannedHere')}
                end={s.origin === 'linked' && <button type="button" className="textlink danger-text" aria-label={`${t('systems.unlink')} ${s.label}`} onClick={() => void unlink(s)}>{t('systems.unlink')}</button>} />
            ))}
          </div>
        ) : <div className="card pad"><h2>{t('systems.scanFirst')}</h2><p className="muted">{t('systems.emptyBody')}</p></div>}
        {vault.incoming.length > 0 && (
          <div className="section">
            <div className="section-head"><h2>{t('systems.waiting')}</h2></div>
            <div className="card">
              {vault.incoming.map((i) => (
                <Row key={i.code} icon="mail" title={i.gates.map((g) => g.name).join(', ')} detail={t('systems.fromSomeone', { name: i.fromName || t('systems.someone'), code: i.code })} onClick={() => void accept(i.code)} />
              ))}
            </div>
          </div>
        )}
        <Button icon="link" onClick={() => go('/link')}>{t(linked ? 'systems.linkAnother' : 'systems.scanQr')}</Button>
        <Button kind="quiet" onClick={() => void accept()}>{t('systems.enterCode')}</Button>
        <p className="small muted center">{t(me.guest ? 'systems.guestNote' : 'systems.signedInNote')}</p>
      </div>
    </Screen>
  );
}

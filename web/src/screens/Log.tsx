import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clearLog, readLog } from '../log';
import { useSession } from '../session';
import { Row, Screen, useDialogs } from '../ui';

export function Log() {
  const { t, i18n } = useTranslation();
  const { me, vault } = useSession();
  const { ask } = useDialogs();
  const [, redraw] = useState(0);
  // `vault` changes after an open, so the list is read again then.
  void vault;
  const rows = readLog(me.uid);
  const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const clear = async () => {
    if ((await ask({ title: t('web.clearLogTitle'), ok: t('log.clear'), cancel: t('common.cancel'), danger: true })) === null) return;
    clearLog(me.uid);
    redraw((n) => n + 1);
  };
  return (
    <Screen title={t('nav.log')} action={rows.length > 0 && <button type="button" className="textlink" onClick={() => void clear()}>{t('log.clear')}</button>}>
      <div className="stack">
        {rows.length === 0 ? <div className="card pad"><p className="muted">{t('web.logEmpty')}</p></div> : (
          <div className="card">
            {rows.map((r) => (
              <Row key={`${r.at}${r.name}`} icon={r.ok ? 'check' : 'close'} title={r.name} detail={[t(r.ok ? 'gates.opened' : 'gates.failed'), r.detail, time.format(r.at)].filter(Boolean).join(' · ')} />
            ))}
          </div>
        )}
        <p className="small muted center">{t('web.logNote')}</p>
      </div>
    </Screen>
  );
}

import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { call, errText } from '../api';
import { useSession } from '../session';
import { Button, Screen, useDialogs } from '../ui';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Link() {
  const { t } = useTranslation();
  const { setVault } = useSession();
  const { attempt, toast } = useDialogs();
  const [round, setRound] = useState(0);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [json, setJson] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setQr(null);
    setError('');
    void (async () => {
      try {
        // Strict Mode runs this twice. Only the second run may ask for a code.
        await pause(0);
        if (!live) return;
        const link = await call('linkStart', {});
        const image = await QRCode.toDataURL(link.qr, { margin: 1, width: 480, errorCorrectionLevel: 'M' });
        if (!live) return;
        setQr(image);
        let misses = 0;
        while (live) {
          try {
            const { linked } = await call('linkWait', { uuid: link.uuid });
            misses = 0;
            if (linked) {
              const v = await call('vault', {});
              setVault(v);
              if (live) { toast(t('web.linkedOk')); location.replace('#/'); }
              return;
            }
            await pause(500);
          } catch (e) {
            const known = (e as { details?: { key?: string } }).details?.key;
            if (known || ++misses >= 5) throw e;
            await pause(2000 * misses);
          }
        }
      } catch (e) {
        if (!live) return;
        setQr(null);
        const key = (e as { details?: { key?: string } }).details?.key;
        setError(key === 'link.linkFailed' ? t('web.linkExpired') : errText(e));
      }
    })();
    return () => { live = false; };
    // A new round is the only reason to start over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  const importIt = async () => {
    setBusy(true);
    const v = await attempt(() => call('importAccount', { json }));
    setBusy(false);
    if (v) { setJson(''); setVault(v); toast(t('web.linkedOk')); location.replace('#/'); }
  };

  return (
    <Screen title={t('link.title')}>
      <div className="stack">
        <div className="card pad link-card">
          <p>{t('web.scanSteps')}</p>
          <div className="qr">
            {qr ? <img src={qr} alt="QR" width="240" height="240" /> : error ? <p className="error" role="alert">{error}</p> : <span className="spin dark" />}
          </div>
          {qr && <p className="muted waiting" role="status"><span className="spin dark" />{t('web.scanWaiting')}</p>}
          <Button kind="quiet" icon="refresh" onClick={() => setRound((r) => r + 1)}>{t('link.newQr')}</Button>
          <p className="small muted">{t('web.scanSamePhone')}</p>
        </div>
        <details className="card pad">
          <summary>{t('link.importTitle')}</summary>
          <p className="muted">{t('link.importHelp')}</p>
          <label className="field"><span>{t('link.importJson')}</span>
            <textarea rows={4} value={json} onChange={(e) => setJson(e.target.value)} dir="ltr" spellCheck={false} autoComplete="off" /></label>
          <Button busy={busy} disabled={!json.trim()} onClick={() => void importIt()}>{t('link.importContinue')}</Button>
          <p className="small muted">{t('link.importFoot')}</p>
        </details>
      </div>
    </Screen>
  );
}

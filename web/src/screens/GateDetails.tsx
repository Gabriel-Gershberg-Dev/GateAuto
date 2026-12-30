import { lazy, Suspense, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { call } from '../api';
import { Guard } from '../Guard';
import { Barrier, Icon } from '../icons';
import { go, sharePath } from '../router';
import { gateName, useSession } from '../session';
import { Button, LockedSwitch, Row, Screen, useDialogs } from '../ui';
import { useNeedAccount } from './actions';

const MapView = lazy(() => import('../Map'));

export function GateDetails({ id }: { id: string }) {
  const { t } = useTranslation();
  const { vault, setVault, open, opening, opened } = useSession();
  const { ask, attempt, toast, autoPopup } = useDialogs();
  const needAccount = useNeedAccount();
  const gate = vault.gates.find((g) => g.id === id);
  const [name, setName] = useState(gate ? gateName(gate) : '');
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const [saving, setSaving] = useState(false);
  if (!gate) return <Screen title={t('editor.notFound')}><p className="muted pad">{t('gates.title')}</p></Screen>;

  const isOpen = opened.has(id);
  const own = gate.source === 'web';
  const pin = draft ?? (gate.lat != null && gate.lng != null ? { lat: gate.lat, lng: gate.lng } : null);
  const save = async (work: () => ReturnType<typeof call<'rename'>>) => {
    setSaving(true);
    const v = await attempt(work);
    setSaving(false);
    if (v) { setVault(v); toast(t('common.done')); }
    return v;
  };
  const rename = async (e: FormEvent) => {
    e.preventDefault();
    const v = await save(() => call('rename', { gateId: id, name }));
    const now = v?.gates.find((g) => g.id === id);
    if (now) setName(gateName(now));
  };
  const remove = async () => {
    const yes = await ask({ title: t('gates.removeOneTitle'), body: t('gates.removeOneMsg'), ok: t('common.remove'), cancel: t('common.keep'), danger: true });
    if (yes === null) return;
    const v = await attempt(() => call('remove', { gateIds: [id] }));
    if (v) { location.replace('#/'); setVault(v); }
  };
  const seconds = (ms: number) => t('editor.cooldownValue', { seconds: Math.round(ms / 1000) });
  const locked = <span className="locked"><Icon name="lock" size={14} /></span>;

  return (
    <Screen title={gateName(gate)}>
      <div className="stack">
        <button type="button" className={isOpen ? 'big-open is-open' : 'big-open'} disabled={gate.shareDisabled || opening.has(id)} onClick={() => void open(gate)}>
          {opening.has(id) ? <span className="spin" /> : <Barrier opened={isOpen} size={32} />}
          <span>{opening.has(id) ? t('editor.opening') : isOpen ? t('gates.opened') : t('open')}</span>
        </button>
        {gate.shareDisabled && <p className="notice"><span className="dot" /><span>{t('gates.shareDisabledMsg')}</span></p>}

        <form className="card pad" onSubmit={rename}>
          <label className="field"><span>{t('editor.displayName')}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} dir="auto" placeholder={gate.name} /></label>
          <p className="small muted">{t('editor.palGateName', { name: gate.name })}. {!own && t('web.nameNote')}</p>
          <Button type="submit" kind="quiet" busy={saving} disabled={name.trim() === gateName(gate)}>{t('common.save')}</Button>
        </form>

        {(pin || own) && (
          <div className="card map-card">
            <Guard><Suspense fallback={<div className="map" />}>
              <MapView label={t('editor.locationPin')} pins={pin ? [{ id, name: gateName(gate), ...pin, radius: gate.radiusMeters }] : []}
                onPick={own ? (lat, lng) => setDraft({ lat, lng }) : undefined} />
            </Suspense></Guard>
            <div className="pad map-foot">
              <p className="small muted">{t(own ? 'web.pinHere' : 'web.pinFromPhone')}</p>
              {draft && <Button busy={saving} onClick={() => void save(() => call('pin', { gateId: id, ...draft })).then((v) => v && setDraft(null))}>{t('web.savePin')}</Button>}
            </div>
          </div>
        )}

        <div className="card">
          <Row title={t('autoOpen.title')} detail={t('web.autoOnly')} end={<LockedSwitch on={gate.enabled} label={t('web.autoLocked', { name: gateName(gate) })} />} />
          {!own && (
            <>
              <Row title={t('gates.hintRadius')} detail={t('gates.markMeters', { meters: gate.radiusMeters })} onClick={autoPopup} end={locked} />
              <Row title={t('gates.hintBt')} detail={gate.bluetooth.required ? gate.bluetooth.devices.map((d) => d.name).filter(Boolean).join(', ') || t('web.on') : t('gates.hintBtOff')} onClick={autoPopup} end={locked} />
              <Row title={t('editor.cooldown')} detail={seconds(gate.cooldownMs)} onClick={autoPopup} end={locked} />
              <Row title={t('editor.hold')} detail={gate.holdEnabled ? seconds(gate.holdMs) : t('web.off')} onClick={autoPopup} end={locked} />
              <p className="small muted pad">{t('web.autoSettingsNote')}</p>
            </>
          )}
        </div>

        <div className="card">
          <Row title={t(own ? 'web.addedHere' : 'web.fromPhone')} detail={gate.origin === 'shared' ? t('gates.hintFrom', { name: gate.sharedFromName || t('systems.someone') }) : t('systems.linked')} />
          {gate.origin === 'linked' && <Row icon="share" title={t('editor.shareThis')} onClick={() => { if (!needAccount()) go(sharePath([id])); }} />}
          <Row icon="trash" danger title={t('common.remove')} onClick={() => void remove()} />
        </div>
      </div>
    </Screen>
  );
}

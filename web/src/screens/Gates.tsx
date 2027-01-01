import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WebGate, WebList } from '../api';
import { Barrier, Icon } from '../icons';
import { gatePath, go, sharePath } from '../router';
import { distanceTo, gateName, useSession } from '../session';
import { Button, LockedSwitch, useDialogs } from '../ui';
import { call } from '../api';
import { useAcceptInvite, useNeedAccount, useVerifyEmail } from './actions';
import { Rings } from './SignIn';

type Section = { list: WebList | null; gates: WebGate[] };

export function Gates({ current }: { current?: string }) {
  const { t } = useTranslation();
  const s = useSession();
  const { ask, attempt } = useDialogs();
  const needAccount = useNeedAccount();
  const accept = useAcceptInvite();
  const verify = useVerifyEmail();
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const { gates, lists, incoming } = s.vault;
  const selecting = picked !== null;

  const sections = useMemo<Section[]>(() => {
    const byId = new Map(gates.map((g) => [g.id, g]));
    const inList = new Set(lists.flatMap((l) => l.gateIds));
    const rest = gates.filter((g) => !inList.has(g.id));
    return [
      ...lists.map((list) => ({ list, gates: list.gateIds.flatMap((id) => byId.get(id) ?? []) })),
      ...(rest.length ? [{ list: null, gates: rest }] : []),
    ];
  }, [gates, lists]);

  const pick = (id: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const ids = gates.filter((g) => picked?.has(g.id)).map((g) => g.id);

  const without = (gone: string[]) =>
    lists.map((l) => ({ ...l, gateIds: l.gateIds.filter((id) => !gone.includes(id)) })).filter((l) => l.gateIds.length > 0);

  const addToList = async () => {
    let target: string | null = 'new';
    if (lists.length) {
      target = await ask({
        title: t('gates.listAddTitle'), body: t('gates.listAddMsg'), cancel: t('common.cancel'),
        choices: [
          ...lists.map((l) => ({ id: l.id, label: l.name || t('gates.listDefault') })),
          { id: 'new', label: t('gates.listAddNew') },
          ...(ids.some((id) => lists.some((l) => l.gateIds.includes(id))) ? [{ id: 'none', label: t('gates.listRemoveA11y') }] : []),
        ],
      });
    }
    if (target === null) return;
    let next = without(ids);
    if (target === 'new') {
      const name = await ask({
        title: t('gates.listTitle'), body: t('gates.listMsg'), ok: t('gates.listMake'), cancel: t('common.cancel'),
        input: { label: t('web.listName'), maxLength: 80 },
      });
      if (name === null) return;
      next = [...next, { id: crypto.randomUUID(), name, gateIds: ids, expanded: true }];
    } else if (target !== 'none') {
      const old = lists.find((l) => l.id === target)!;
      const row = { ...old, expanded: true, gateIds: [...old.gateIds.filter((id) => !ids.includes(id)), ...ids] };
      next = lists.flatMap((l) => (l.id === target ? [row] : next.filter((n) => n.id === l.id)));
    }
    setPicked(null);
    await s.saveLists(next);
  };

  const remove = async () => {
    const one = ids.length === 1;
    const yes = await ask({
      title: t(one ? 'gates.removeOneTitle' : 'gates.removeTitle'), body: t(one ? 'gates.removeOneMsg' : 'gates.removeMsg'),
      ok: t('common.remove'), cancel: t('common.keep'), danger: true,
    });
    if (yes === null) return;
    const v = await attempt(() => call('remove', { gateIds: ids }));
    if (v) { s.setVault(v); setPicked(null); }
  };

  const share = () => {
    if (needAccount()) return;
    setPicked(null);
    go(sharePath(ids));
  };

  /** Moves the one picked gate inside its own card. */
  const move = (by: -1 | 1) => {
    const id = ids[0];
    const section = sections.find((x) => x.gates.some((g) => g.id === id))!;
    const row = section.gates.map((g) => g.id);
    const at = row.indexOf(id);
    if (at + by < 0 || at + by >= row.length) return;
    [row[at], row[at + by]] = [row[at + by], row[at]];
    if (section.list) return void s.saveLists(lists.map((l) => (l.id === section.list!.id ? { ...l, gateIds: row } : l)));
    const byId = new Map(gates.map((g) => [g.id, g]));
    const queue = row.map((x) => byId.get(x)!);
    const loose = new Set(row);
    void s.saveOrder(gates.map((g) => (loose.has(g.id) ? queue.shift()! : g)));
  };
  const single = ids.length === 1 ? sections.find((x) => x.gates.some((g) => g.id === ids[0])) : undefined;

  const manage = async (list: WebList) => {
    const what = await ask({
      title: list.name || t('gates.listDefault'), cancel: t('common.cancel'),
      choices: [{ id: 'rename', label: t('gates.listRename') }, { id: 'ungroup', label: t('gates.listUngroup') }],
    });
    if (what === 'rename') {
      const name = await ask({ title: t('gates.listRenameTitle'), ok: t('common.save'), cancel: t('common.cancel'), input: { label: t('web.listName'), value: list.name, maxLength: 80 } });
      if (name !== null) await s.saveLists(lists.map((l) => (l.id === list.id ? { ...l, name } : l)));
    } else if (what === 'ungroup') {
      const yes = await ask({ title: t('gates.listUngroupTitle'), body: t('gates.listUngroupMsg'), ok: t('gates.listUngroup'), cancel: t('common.cancel') });
      if (yes !== null) await s.saveLists(lists.filter((l) => l.id !== list.id));
    }
  };

  return (
    <section className="gates">
      {selecting ? (
        <header className="top">
          <h1>{ids.length ? t('gates.listCount', { count: ids.length }) : t('gates.selectTitle')}</h1>
          <Button kind="pill" onClick={() => setPicked(null)}>{t('common.done')}</Button>
        </header>
      ) : (
        <header className="top">
          <div><span className="eyebrow">GateAuto</span><h1>{t('gates.title')}</h1></div>
          <button type="button" className={s.refreshing ? 'round turning' : 'round'} aria-label={t('gates.refresh')} disabled={s.refreshing} onClick={() => void s.refresh()}><Icon name="refresh" /></button>
          <button type="button" className="round" aria-label={t('nav.log')} onClick={() => go('/log')}><Icon name="log" /></button>
          <button type="button" className="round" aria-label={t('nav.settings')} onClick={() => go('/settings')}><Icon name="settings" /></button>
        </header>
      )}

      {/* Invites sent to an address stay hidden until it is verified, so say so here. */}
      {!selecting && !s.me.guest && s.me.email && !s.me.verified && (
        <div className="notice">
          <Icon name="mail" size={18} />
          <span className="grow">{t('web.verifyNotice')}</span>
          <button type="button" className="textlink" onClick={() => void verify()}>{t('web.verifyAction')}</button>
        </div>
      )}
      {!selecting && incoming.map((i) => (
        <div className="notice" key={i.code}>
          <span className="dot" />
          <span className="grow">{t('web.invitedBy', { name: i.fromName || t('systems.someone') })}</span>
          <button type="button" className="textlink" onClick={() => void accept(i.code)}>{t('web.review')}</button>
        </div>
      ))}

      {gates.length === 0 ? (
        <div className="empty card">
          <Rings />
          <span className="tile"><Barrier waves /></span>
          <h2>{t('systems.scanFirst')}</h2>
          <p className="muted">{t('systems.emptyBody')}</p>
          <Button icon="link" onClick={() => go('/link')}>{t('systems.scanQr')}</Button>
          <Button kind="quiet" onClick={() => void accept()}>{t('systems.enterCode')}</Button>
        </div>
      ) : (
        <>
          {!selecting && <MainCard />}
          {sections.map(({ list, gates: rows }) => {
            const open = !list || list.expanded || selecting;
            const title = list ? list.name || t('gates.listDefault') : lists.length ? t('gates.title') : null;
            return (
              <div key={list?.id ?? 'rest'} className="section">
                {title && (
                  <div className="section-head">
                    {list && !selecting ? (
                      <>
                        <h2><button type="button" onClick={() => void manage(list)}><bdi>{title}</bdi></button></h2>
                        <button type="button" className="fold" aria-expanded={open} aria-label={`${title}, ${t(open ? 'gates.listA11yCollapse' : 'gates.listA11yExpand')}`}
                          onClick={() => void s.saveLists(lists.map((l) => (l.id === list.id ? { ...l, expanded: !l.expanded } : l)))}>
                          {t('gates.listCount', { count: rows.length })}<Icon name={open ? 'up' : 'down'} size={16} />
                        </button>
                      </>
                    ) : <><h2><bdi>{title}</bdi></h2><span className="muted small">{t('gates.listCount', { count: rows.length })}</span></>}
                  </div>
                )}
                {open && (
                  <div className="card">
                    <Rings />
                    <ul>{rows.map((g) => <GateRow key={g.id} gate={g} picked={picked ? picked.has(g.id) : null} onPick={() => pick(g.id)} current={g.id === current} />)}</ul>
                  </div>
                )}
              </div>
            );
          })}
          {!selecting && (
            <div className="pills">
              <Button kind="pill" icon="share" onClick={() => { if (!needAccount()) setPicked(new Set()); }}>{t('gates.share')}</Button>
              <Button kind="pill" icon="plus" onClick={() => setPicked(new Set())}>{t('gates.listTitle')}</Button>
              <Button kind="pill" icon="edit" onClick={() => setPicked(new Set())}>{t('web.select')}</Button>
            </div>
          )}
        </>
      )}

      {selecting && (
        <div className="bar" role="toolbar" aria-label={t('gates.selectMany')}>
          <button type="button" disabled={!single || single.gates[0].id === ids[0]} onClick={() => move(-1)} aria-label={t('web.moveUp')}><Icon name="up" /></button>
          <button type="button" disabled={!single || single.gates.at(-1)!.id === ids[0]} onClick={() => move(1)} aria-label={t('web.moveDown')}><Icon name="down" /></button>
          <button type="button" disabled={!ids.length} onClick={() => void addToList()}><Icon name="list" />{t('gates.listAction')}</button>
          <button type="button" disabled={!ids.length} onClick={share}><Icon name="share" />{t('gates.shareAction')}</button>
          <button type="button" className="danger-text" disabled={!ids.length} onClick={() => void remove()}><Icon name="trash" />{t('common.remove')}</button>
        </div>
      )}
    </section>
  );
}

function useWhen() {
  const { t, i18n } = useTranslation();
  return (at: number) => {
    const mins = Math.round((Date.now() - at) / 60_000);
    if (mins < 1) return t('web.justNow');
    const f = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' });
    if (mins < 60) return f.format(-mins, 'minute');
    if (mins < 60 * 24) return f.format(-Math.round(mins / 60), 'hour');
    return f.format(-Math.round(mins / 1440), 'day');
  };
}

/** Slim card for one gate: the nearest, or the last one used until the browser knows where you are. */
function MainCard() {
  const { t, i18n } = useTranslation();
  const { autoPopup } = useDialogs();
  const { vault, place, locating, locate, open, opening, opened } = useSession();
  const when = useWhen();
  const usable = vault.gates.filter((g) => !g.shareDisabled);
  const near = usable
    .flatMap((g) => { const d = distanceTo(g, place); return d == null ? [] : [{ g, d }]; })
    .sort((a, b) => a.d - b.d)[0];
  const last = [...usable].sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0];
  const gate = near?.g ?? last;
  if (!gate) return null;
  const auto = vault.gates.filter((g) => g.enabled).length;
  const isOpen = opened.has(gate.id);
  const far = near && (near.d < 1000
    ? t('web.meters', { n: Math.round(near.d / 10) * 10 })
    : t('web.km', { n: (near.d / 1000).toLocaleString(i18n.language, { maximumFractionDigits: near.d < 10_000 ? 1 : 0 }) }));
  const status = isOpen ? `${t('gates.opened')} · ${t('web.justNow')}` : far ?? (gate.lastOpenedAt ? t('web.openedAgo', { when: when(gate.lastOpenedAt) }) : t('web.tapOpen'));
  const canLocate = !place && vault.gates.some((g) => g.lat != null);
  return (
    <div className={isOpen ? 'hero is-open' : 'hero'}>
      <div className="hero-line">
        <button type="button" onClick={autoPopup}><span className="dot" />{auto ? t('web.autoLine', { count: auto }) : t('web.autoLineNone')}</button>
        {canLocate && <button type="button" className="locate" disabled={locating} onClick={locate}><Icon name="target" size={14} />{t(locating ? 'web.locating' : 'web.findNearest')}</button>}
      </div>
      <div className="hero-main">
        <span className="hero-tile"><Barrier waves={gate.enabled} opened={isOpen} /></span>
        <div className="grow">
          <div className="hero-name"><bdi>{gateName(gate)}</bdi>{(near || gate.lastOpenedAt) && <span> · {t(near ? 'web.nearest' : 'web.lastUsed')}</span>}</div>
          <div className="hero-status">{status}</div>
        </div>
        <span className="hero-open">
          <Rings className="hero-rings" />
          <button type="button" aria-label={t('web.openGate', { name: gateName(gate) })} disabled={opening.has(gate.id)} onClick={() => void open(gate)}>
            {opening.has(gate.id) ? <span className="spin" /> : isOpen ? <Icon name="check" /> : t('open')}
          </button>
        </span>
      </div>
    </div>
  );
}

function GateRow({ gate, picked, onPick, current }: { gate: WebGate; picked: boolean | null; onPick: () => void; current: boolean }) {
  const { t } = useTranslation();
  const { open, opening, opened } = useSession();
  const name = gateName(gate);
  const isOpen = opened.has(gate.id);
  const noPin = gate.lat == null;
  const bits = [t(gate.enabled ? 'web.autoShort' : 'web.manualShort'), noPin ? t('web.noPin') : t('gates.markMeters', { meters: gate.radiusMeters })];
  if (gate.bluetooth.required) bits.push(t('gates.markBt'));
  if (gate.origin === 'shared') bits.push(t('gates.markShared'));
  const status = isOpen ? `${t('gates.opened')} · ${t('web.justNow')}` : gate.shareDisabled ? t('gates.shareDisabledTitle') : bits.map((b) => `\u2068${b}\u2069`).join(' · ');
  const text = (
    <>
      <span className={isOpen ? 'tile ok' : gate.enabled ? 'tile' : 'tile off'}><Barrier opened={isOpen} waves={gate.enabled} /></span>
      <span className="grow">
        <span className="gate-name" dir="auto">{name}</span>
        <span className={isOpen ? 'gate-status ok-text' : gate.shareDisabled ? 'gate-status warn-text' : 'gate-status'}>{status}</span>
      </span>
    </>
  );
  if (picked !== null) {
    return (
      <li><button type="button" role="checkbox" aria-checked={picked} className="gate pick" onClick={onPick}>
        {text}<span className={picked ? 'tick on' : 'tick'}>{picked && <Icon name="check" size={16} />}</span>
      </button></li>
    );
  }
  return (
    <li className={current ? 'gate current' : 'gate'}>
      <button type="button" className="gate-main" aria-label={`${t('web.details', { name })}. ${status}`} onClick={() => go(gatePath(gate.id))}>{text}</button>
      <span className="auto"><span aria-hidden="true">{t('autoOpen.auto')}</span><LockedSwitch on={gate.enabled} label={t('web.autoLocked', { name })} /></span>
      <button type="button" className={isOpen ? 'open is-open' : 'open'} aria-label={t('web.openGate', { name })} disabled={gate.shareDisabled || opening.has(gate.id)} onClick={() => void open(gate)}>
        {opening.has(gate.id) ? <span className="spin" /> : isOpen ? <Icon name="check" size={22} /> : t('open')}
      </button>
    </li>
  );
}

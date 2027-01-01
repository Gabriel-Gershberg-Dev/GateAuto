import { onIdTokenChanged, reload, type User } from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { haversineMeters } from '../../src/geo/haversine';
import { call, errText, type Vault, type WebGate, type WebList } from './api';
import { auth } from './firebase';
import { addLog } from './log';
import { useDialogs } from './ui';

type Me = { user: User; uid: string; guest: boolean; name: string; email: string | null; verified: boolean };
export type Place = { lat: number; lng: number };
type Session = {
  me: Me;
  vault: Vault;
  setVault: (v: Vault) => void;
  refresh: () => Promise<void>;
  refreshing: boolean;
  /** Gate ids that are opening now, and those that opened a moment ago. */
  opening: ReadonlySet<string>;
  opened: ReadonlySet<string>;
  open: (g: WebGate) => Promise<void>;
  place: Place | null;
  locating: boolean;
  locate: () => void;
  saveLists: (lists: WebList[]) => Promise<void>;
  saveOrder: (gates: WebGate[]) => Promise<void>;
};
const Ctx = createContext<Session>(null!);
export const useSession = () => useContext(Ctx);
export const gateName = (g: WebGate) => g.nameOverride?.trim() || g.name;
export const distanceTo = (g: WebGate, from: Place | null) =>
  from && g.lat != null && g.lng != null ? haversineMeters(from, { lat: g.lat, lng: g.lng }) : null;

/** `undefined` until Firebase has looked for an earlier sign-in. */
export function useMe(): Me | null | undefined {
  const [me, setMe] = useState<Me | null | undefined>();
  useEffect(
    () =>
      onIdTokenChanged(auth, (user) =>
        setMe(user && {
          user,
          uid: user.uid,
          guest: user.isAnonymous,
          name: user.displayName ?? '',
          email: user.email,
          verified: user.emailVerified,
        }),
      ),
    [],
  );
  return me;
}

const toggled = (set: ReadonlySet<string>, id: string, on: boolean) => {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};

export function SessionProvider({ me, children, loading }: { me: Me; children: ReactNode; loading: (error: string | null, retry: () => void) => ReactNode }) {
  const { t } = useTranslation();
  const { toast } = useDialogs();
  const [vault, setVault] = useState<Vault | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [opening, setOpening] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [place, setPlace] = useState<Place | null>(null);
  const [locating, setLocating] = useState(false);
  const busy = useRef(new Set<string>());
  const loadedAt = useRef(0);
  const { user, uid, guest } = me;

  const load = useCallback(async () => {
    try {
      // A token from before they verified still says "not verified" for up to an hour, which hides their invites.
      if (user.emailVerified && !(await user.getIdTokenResult()).claims.email_verified) await user.getIdToken(true);
      const v = await call('vault', {});
      loadedAt.current = Date.now();
      setVault(v);
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  }, [user]);

  // `guest` changes when a guest upgrades.
  useEffect(() => void load(), [load, uid, guest]);

  // The phone may have changed something while this tab was in the background,
  // or they just opened the link that verifies their email.
  useEffect(() => {
    const onShow = async () => {
      if (document.visibilityState !== 'visible') return;
      if (user.email && !user.emailVerified) {
        await reload(user).catch(() => undefined);
        if (user.emailVerified) return void load();
      }
      if (Date.now() - loadedAt.current > 60_000) void load();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [load, user]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const { warning, ...v } = await call('refresh', {});
      loadedAt.current = Date.now();
      setVault(v);
      toast(warning ? `PalGate: ${warning}` : t('web.refreshed'), Boolean(warning));
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setRefreshing(false);
    }
  }, [t, toast]);

  const open = useCallback(
    async (g: WebGate) => {
      if (busy.current.has(g.id)) return;
      busy.current.add(g.id);
      setOpening((s) => toggled(s, g.id, true));
      try {
        const { lastOpenedAt } = await call('open', { gateId: g.id });
        navigator.vibrate?.(30);
        setVault((v) => v && { ...v, gates: v.gates.map((x) => (x.id === g.id ? { ...x, lastOpenedAt, lastResult: 'opened' } : x)) });
        addLog(uid, { at: lastOpenedAt, name: gateName(g), ok: true });
        setOpened((s) => toggled(s, g.id, true));
        setTimeout(() => setOpened((s) => toggled(s, g.id, false)), 4000);
      } catch (e) {
        const detail = errText(e);
        addLog(uid, { at: Date.now(), name: gateName(g), ok: false, detail });
        toast(`${t('gates.couldntOpen')} · ${gateName(g)}. ${detail}`, true);
      } finally {
        busy.current.delete(g.id);
        setOpening((s) => toggled(s, g.id, false));
      }
    },
    [t, toast, uid],
  );

  const position = useCallback(
    (quiet: boolean) => {
      if (!navigator.geolocation) return;
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (p) => { setLocating(false); setPlace({ lat: p.coords.latitude, lng: p.coords.longitude }); },
        () => { setLocating(false); if (!quiet) toast(t('web.locDenied'), true); },
        { maximumAge: 60_000, timeout: 15_000 },
      );
    },
    [t, toast],
  );
  // Only ask on a tap. When it was allowed before, use it right away.
  useEffect(() => {
    navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state === 'granted' && position(true), () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveLists = useCallback(
    async (lists: WebList[]) => {
      let before: WebList[] = [];
      setVault((v) => { if (v) before = v.lists; return v && { ...v, lists }; });
      try {
        await call('saveLists', { lists });
      } catch (e) {
        setVault((v) => v && { ...v, lists: before });
        toast(errText(e), true);
      }
    },
    [toast],
  );
  const saveOrder = useCallback(
    async (gates: WebGate[]) => {
      setVault((v) => v && { ...v, gates });
      try {
        await call('saveOrder', { order: gates.map((g) => g.id) });
      } catch (e) {
        toast(errText(e), true);
      }
    },
    [toast],
  );

  const value = useMemo(
    () => vault && {
      me, vault, setVault, refresh, refreshing, opening, opened, open, place, locating,
      locate: () => position(false), saveLists, saveOrder,
    },
    [me, vault, refresh, refreshing, opening, opened, open, place, locating, position, saveLists, saveOrder],
  );
  if (!value) return loading(error, () => { setError(null); void load(); });
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

import { palGateDeviceKey } from '../../src/share/inviteLogic';
import type { PalGateCredentials } from '../../src/palgate/types';
import type { GateOverlay, SystemRow, WebGate, WebList } from './types';

type Raw = Record<string, unknown>;

export const MAX_WEB_SYSTEMS = 8;
export const MAX_WEB_GATES = 48;
/** Same limits as CLOUD_MAX_* in src/data/cloudVault.ts. */
export const PHONE_MAX_GATES = 24;
export const PHONE_MAX_SYSTEMS = 8;
export const MIN_OPEN_GAP_MS = 2_000;
export const MAX_OPENS_PER_MINUTE = 20;

const text = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';
const textOrNull = (v: unknown, max: number): string | null => text(v, max) || null;

export function numberIn(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return null;
  return v;
}

/** Firestore ids cannot hold a slash. Same rule as the phone app. */
export function docId(id: string): string {
  return String(id).replace(/\//g, '_').trim().slice(0, 700) || 'item';
}

export function gateFromDoc(id: string, d: Raw, source: WebGate['source']): WebGate {
  const bt = (d.bluetooth && typeof d.bluetooth === 'object' ? d.bluetooth : {}) as Raw;
  return {
    id,
    deviceId: text(d.deviceId, 120) || id,
    systemId: textOrNull(d.systemId, 80),
    origin: d.origin === 'shared' ? 'shared' : 'linked',
    sharedInviteCode: textOrNull(d.sharedInviteCode, 16),
    sharedFromName: textOrNull(d.sharedFromName, 80),
    name: text(d.name, 120) || text(d.displayName, 120) || text(d.deviceId, 120) || id,
    nameOverride: textOrNull(d.nameOverride, 120),
    enabled: Boolean(d.enabled),
    lat: numberIn(d.lat, -90, 90),
    lng: numberIn(d.lng, -180, 180),
    radiusMeters: numberIn(d.radiusMeters, 1, 1000) ?? 50,
    cooldownMs: numberIn(d.cooldownMs, 0, 3_600_000) ?? 30_000,
    holdEnabled: Boolean(d.holdEnabled),
    holdMs: numberIn(d.holdMs, 0, 90_000) ?? 0,
    bluetooth: {
      required: Boolean(bt.required),
      devices: (Array.isArray(bt.devices) ? (bt.devices as Raw[]) : []).slice(0, 12).map((x) => ({
        ...(text(x?.name, 80) ? { name: text(x.name, 80) } : {}),
        ...(text(x?.address, 64) ? { address: text(x.address, 64) } : {}),
      })),
    },
    lastOpenedAt: numberIn(d.lastOpenedAt, 0, Number.MAX_SAFE_INTEGER),
    lastResult: textOrNull(d.lastResult, 200),
    shareDisabled: Boolean(d.shareDisabled),
    source,
  };
}

/** A gate document in the exact shape of gateToCloud in src/data/cloudVault.ts, with Auto-open off. */
export function phoneGateDoc(own: Raw, systemId: string, sortIndex: number): Raw {
  const g = gateFromDoc(String(own.id), own, 'web');
  return {
    displayName: g.nameOverride || g.name,
    deviceId: g.deviceId,
    systemId,
    origin: g.origin,
    sharedInviteCode: g.sharedInviteCode,
    sharedFromName: g.sharedFromName,
    name: g.name,
    nameOverride: g.nameOverride,
    enabled: false,
    lat: g.lat,
    lng: g.lng,
    radiusMeters: Math.min(150, Math.max(10, Math.round(g.radiusMeters))),
    cooldownMs: Math.round(g.cooldownMs),
    holdEnabled: g.holdEnabled,
    holdMs: Math.round(g.holdMs),
    bluetooth: { required: false, devices: [] },
    lastOpenedAt: null,
    lastResult: null,
    shareDisabled: false,
    sortIndex: Math.min(63, Math.max(0, sortIndex)),
  };
}

export function credentialsFromDoc(d: Raw | undefined): PalGateCredentials | null {
  if (!d) return null;
  const sessionToken = String(d.sessionToken ?? '').trim().toLowerCase();
  const phoneNumber = Number(d.phoneNumber);
  const tokenType = Number(d.tokenType);
  if (!/^[0-9a-f]{32}$/.test(sessionToken)) return null;
  if (!Number.isFinite(phoneNumber) || phoneNumber <= 0) return null;
  if (tokenType !== 0 && tokenType !== 1 && tokenType !== 2) return null;
  return { sessionToken, phoneNumber, tokenType };
}

/**
 * The phone's gates, then the gates added on the web, with the web's own names
 * and hidden marks on top. A web row that the phone also has is dropped.
 */
export function mergeGates(
  phone: WebGate[],
  overlays: Map<string, GateOverlay>,
  order: string[],
  options: { includeHidden?: boolean } = {},
): WebGate[] {
  const phoneKeys = new Set(phone.map(palGateDeviceKey).filter(Boolean));
  const own: WebGate[] = [];
  for (const [id, o] of overlays) {
    if (!o.own) continue;
    const gate = gateFromDoc(String(o.own.id ?? id), o.own as Raw, 'web');
    if (phoneKeys.has(palGateDeviceKey(gate))) continue;
    own.push(gate);
  }
  const rows = [...phone, ...own]
    .map((gate) => {
      const o = overlays.get(docId(gate.id));
      if (!o) return { gate, hidden: false };
      const webNewer = (o.lastOpenedAt ?? 0) > (gate.lastOpenedAt ?? 0);
      return {
        hidden: Boolean(o.hidden),
        gate: {
          ...gate,
          nameOverride: o.nameOverride !== undefined ? o.nameOverride : gate.nameOverride,
          lastOpenedAt: webNewer ? (o.lastOpenedAt ?? null) : gate.lastOpenedAt,
          lastResult: webNewer ? (o.lastResult ?? null) : gate.lastResult,
          enabled: gate.source === 'web' ? false : gate.enabled,
        },
      };
    })
    .filter((r) => options.includeHidden || !r.hidden)
    .map((r) => r.gate);
  const rank = new Map(order.map((id, i) => [id, i]));
  return rows
    .map((gate, i) => ({ gate, key: rank.get(gate.id) ?? order.length + i }))
    .sort((a, b) => a.key - b.key)
    .map((r) => r.gate);
}

/** The PalGate login that opens this gate, or null when it may not be opened. */
export function systemForGate(gate: WebGate, systems: SystemRow[]): SystemRow | null {
  const own = gate.systemId ? systems.find((s) => s.id === gate.systemId) : undefined;
  if (own) {
    if (own.origin === 'shared' && !allowed(own.allowedDeviceIds, gate.deviceId)) return null;
    return own;
  }
  if (gate.origin === 'shared') return null;
  return systems.find((s) => s.origin === 'linked' && s.source === gate.source) ?? null;
}

function allowed(ids: string[] | null, deviceId: string): boolean {
  if (!ids || ids.length === 0) return true;
  return ids.includes(deviceId) || ids.includes(deviceId.split(':')[0]);
}

export type RateState = { opens: number[]; last: Record<string, number> };

/** Returns the next state, or null when this open comes too soon. */
export function nextRate(prev: Partial<RateState> | undefined, gateId: string, now: number): RateState | null {
  const opens = (prev?.opens ?? []).filter((t) => now - t < 60_000);
  const last: Record<string, number> = {};
  for (const [id, t] of Object.entries(prev?.last ?? {})) if (now - t < 60_000) last[id] = t;
  if (opens.length >= MAX_OPENS_PER_MINUTE) return null;
  if (last[gateId] !== undefined && now - last[gateId] < MIN_OPEN_GAP_MS) return null;
  return { opens: [...opens, now], last: { ...last, [gateId]: now } };
}

export function cleanLists(raw: unknown): WebList[] {
  if (!Array.isArray(raw)) return [];
  const claimed = new Set<string>();
  const seen = new Set<string>();
  const out: WebList[] = [];
  for (const item of raw.slice(0, 24)) {
    const r = (item ?? {}) as Raw;
    const id = text(r.id, 60);
    if (!id || seen.has(id)) continue;
    const gateIds = cleanIds(r.gateIds).filter((g) => !claimed.has(g));
    if (gateIds.length === 0) continue;
    gateIds.forEach((g) => claimed.add(g));
    seen.add(id);
    out.push({ id, name: text(r.name, 80), gateIds, expanded: r.expanded !== false });
  }
  return out;
}

export function cleanIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((v) => text(v, 200)).filter(Boolean))].slice(0, 100);
}

type Device = { deviceId: string; name: string };

/** PalGate `devices` payload to a flat list. Mirrors parseDevicesResponse in src/data/gatesStore.ts. */
export function parseDevices(raw: unknown): Device[] {
  if (!raw || typeof raw !== 'object') return [];
  const root = raw as Raw;
  const nested = (root.data as Raw | undefined)?.devices;
  const items = Array.isArray(root.devices)
    ? root.devices
    : Array.isArray(root.data)
      ? root.data
      : Array.isArray(nested)
        ? nested
        : Array.isArray(raw)
          ? raw
          : [];
  const out: Device[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Raw;
    const deviceId = String(d.id ?? d._id ?? d.deviceId ?? d.device_id ?? '').trim();
    if (!deviceId) continue;
    const name =
      [d.name1, d.name, d.nickname, d.deviceName].map((n) => text(n, 120)).find(Boolean) || deviceId;
    let total = 0;
    while (d[`output${total + 1}`] !== undefined) total += 1;
    const outputs: Device[] = [];
    if (total > 1) {
      for (let n = 1; n <= total; n++) {
        if (d[`output${n}`] !== true) continue;
        outputs.push({ deviceId: `${deviceId}:${n}`, name: text(d[`name${n}`], 120) || `${name} - Output ${n}` });
      }
    }
    out.push(...(outputs.length ? outputs : [{ deviceId, name }]));
  }
  return out;
}

import { randomBytes, randomUUID } from 'node:crypto';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  checkToken,
  getDevices,
  openGate as palGateOpen,
  PalGateApiError,
  secondaryInitAttempt,
} from '../../src/palgate/api';
import type { PalGateCredentials } from '../../src/palgate/types';
import { parseAccountExport } from '../../src/data/accountTransfer';
import { mergeAllowedDeviceIds, normalizeAllowedDeviceIds } from '../../src/data/sharedCatalog';
import {
  bytesToInviteCode,
  canShareGate,
  INVITE_MAX_GATES,
  INVITE_MAX_PACKS,
  inviteGateList,
  isValidInviteCode,
  normalizeInviteCode,
  palGateDeviceKey,
  partitionInviteGates,
  sharedGateId,
  toShareGateMap,
  type SharedGatePayload,
} from '../../src/share/inviteLogic';
import {
  applyShareRevokeState,
  inviteMatchesUnlinkedSystem,
  palgateFingerprint,
} from '../../src/share/shareRevokeLogic';
import {
  cleanIds,
  cleanLists,
  credentialsFromDoc,
  docId,
  gateFromDoc,
  MAX_WEB_GATES,
  MAX_WEB_SYSTEMS,
  mergeGates,
  nextRate,
  numberIn,
  parseDevices,
  PHONE_MAX_GATES,
  PHONE_MAX_SYSTEMS,
  phoneGateDoc,
  systemForGate,
  type RateState,
} from './logic';
import type { GateOverlay, SystemRow, WebGate, WebList, WebSystem } from './types';

/**
 * Data rule for this file: the phone app owns `users/{uid}/**`. It rewrites that
 * tree with its own copy, so everything the web changes goes to
 * `webVault/{uid}/**`, which no client can read or write (firestore.rules denies
 * unknown paths). The one exception is copyToPhone: a shared gate accepted here is
 * also ADDED to the phone's tree, which the app loads at its next start. It never
 * changes or deletes a gate there, and the webVault copy stays, because a running
 * app can still erase the new one. Invites use the phone app's exact shape.
 */
type Data = Record<string, unknown>;
export type Caller = { uid: string; email: string | null; name: string | null; anonymous: boolean };

/** `key` is a string id from src/i18n/locales, translated in the browser. */
function fail(key: string, params?: Record<string, unknown>): HttpsError {
  return new HttpsError('failed-precondition', key, { key, params });
}

function palGateFail(e: unknown): HttpsError {
  if (e instanceof HttpsError) return e;
  const status = e instanceof PalGateApiError ? e.status ?? null : null;
  const message = e instanceof Error ? e.message : 'PalGate did not answer';
  return new HttpsError('unavailable', message, { palGate: true, status });
}

const LINK_HOLD_MS = 50_000;

export class WebService {
  constructor(private db: Firestore, private me: Caller) {}

  private phone = () => this.db.collection('users').doc(this.me.uid);
  private web = () => this.db.collection('webVault').doc(this.me.uid);
  private overlay = (gateId: string) => this.web().collection('gates').doc(docId(gateId));
  private state = (name: string) => this.web().collection('state').doc(name);

  private async load(options: { includeHidden?: boolean } = {}) {
    const [pGates, pSystems, pSecrets, wGates, wSystems, main, accepted] = await Promise.all([
      this.phone().collection('gates').get(),
      this.phone().collection('systems').get(),
      this.phone().collection('secrets').get(),
      this.web().collection('gates').get(),
      this.web().collection('systems').get(),
      this.state('main').get(),
      this.db.collection('invites').where('acceptedByUid', '==', this.me.uid).get(),
    ]);
    const secrets = new Map(pSecrets.docs.map((d) => [d.id, d.data()]));
    const systems: SystemRow[] = [];
    const add = (id: string, d: Data, credentials: PalGateCredentials | null, source: 'phone' | 'web') => {
      if (!credentials) return;
      const origin = d.origin === 'shared' ? 'shared' : 'linked';
      systems.push({
        id,
        label: String(d.label ?? 'PalGate').slice(0, 80),
        origin,
        allowedDeviceIds: origin === 'shared' ? normalizeAllowedDeviceIds(d.allowedDeviceIds) : null,
        source,
        credentials,
      });
    };
    pSystems.docs.forEach((d) => add(d.id, d.data(), credentialsFromDoc(secrets.get(d.id)), 'phone'));
    wSystems.docs.forEach((d) => add(d.id, d.data(), credentialsFromDoc(d.data()), 'web'));

    const phoneGates = pGates.docs
      .map((d) => ({ sort: Number(d.get('sortIndex')) || 0, gate: gateFromDoc(d.id, d.data(), 'phone') }))
      .sort((a, b) => a.sort - b.sort)
      .map((r) => r.gate);
    const overlays = new Map(wGates.docs.map((d) => [d.id, d.data() as GateOverlay]));
    const order = cleanIds(main.get('order'));
    const merged = mergeGates(phoneGates, overlays, order, options);

    const hints = accepted.docs.map((d) => ({
      code: d.id,
      status: d.get('status') as string,
      systemUnlinked: typeof d.get('systemUnlinked') === 'boolean' ? (d.get('systemUnlinked') as boolean) : null,
      deviceIds: inviteGateList(d.data()).map((g) => g.deviceId).filter(Boolean),
    }));
    const { gates } = applyShareRevokeState(
      merged,
      hints.filter((h) => h.status === 'revoked'),
      hints.filter((h) => h.status === 'accepted'),
      systems.filter((s) => s.origin === 'shared'),
    );
    // Rows whose hidden mark is set, so Settings can offer to bring them back.
    const hidden = [...overlays.values()].filter((o) => o.hidden).length;
    return { gates: gates as WebGate[], systems, lists: cleanLists(main.get('lists')), hidden };
  }

  async vault() {
    const [{ gates, systems, lists, hidden }, incoming] = await Promise.all([this.load(), this.incoming()]);
    const live = new Set(gates.map((g) => g.id));
    // An accepted share has one login here and a copy on the phone. List it once.
    const print = (x: SystemRow) => palgateFingerprint(x.credentials.phoneNumber, x.credentials.sessionToken);
    const seen = new Set<string>();
    const listed = systems.filter((x) => x.origin === 'linked' || (!seen.has(print(x)) && seen.add(print(x))));
    return {
      gates,
      systems: listed.map(
        (s): WebSystem => ({
          id: s.id,
          label: s.label,
          origin: s.origin,
          source: s.source,
          phoneTail: String(s.credentials.phoneNumber).slice(-4),
        }),
      ),
      lists: lists
        .map((l) => ({ ...l, gateIds: l.gateIds.filter((id) => live.has(id)) }))
        .filter((l) => l.gateIds.length > 0),
      hidden,
      incoming,
    };
  }

  private async gate(rawId: unknown, options: { includeHidden?: boolean } = {}) {
    const id = String(rawId ?? '');
    const data = await this.load(options);
    const gate = data.gates.find((g) => g.id === id);
    if (!gate) throw fail('editor.notFound');
    return { gate, ...data };
  }

  async open(d: Data) {
    const { gate, systems } = await this.gate(d.gateId);
    if (gate.shareDisabled) throw fail('gates.shareDisabled');
    const system = systemForGate(gate, systems);
    if (!system) throw fail('gates.notLinkedMsg');
    const rateRef = this.state('rate');
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(rateRef);
      const next = nextRate(snap.data() as RateState | undefined, docId(gate.id), Date.now());
      if (!next) throw fail('web.tooFast');
      tx.set(rateRef, next);
    });
    try {
      await palGateOpen(system.credentials, gate.deviceId);
    } catch (e) {
      const err = palGateFail(e);
      await this.overlay(gate.id)
        .set({ lastResult: `error: ${err.message}`.slice(0, 200) }, { merge: true })
        .catch(() => undefined);
      throw err;
    }
    const lastOpenedAt = Date.now();
    // The gate is open already: a failed note must not be reported as a failed open.
    await this.overlay(gate.id)
      .set({ lastOpenedAt, lastResult: 'opened' }, { merge: true })
      .catch((e) => console.error('open note failed', e));
    return { lastOpenedAt };
  }

  async rename(d: Data) {
    const { gate } = await this.gate(d.gateId);
    const name = String(d.name ?? '').trim().slice(0, 120);
    await this.overlay(gate.id).set({ nameOverride: name && name !== gate.name ? name : null }, { merge: true });
    return this.vault();
  }

  /** Only for gates added here. A phone gate's pin steers its Auto-open. */
  async pin(d: Data) {
    const { gate } = await this.gate(d.gateId);
    if (gate.source !== 'web') throw fail('web.autoTitle');
    const lat = numberIn(d.lat, -90, 90);
    const lng = numberIn(d.lng, -180, 180);
    if (lat == null || lng == null) throw new HttpsError('invalid-argument', 'Bad pin');
    await this.overlay(gate.id).set({ own: { lat, lng } }, { merge: true });
    return this.vault();
  }

  async remove(d: Data) {
    const ids = new Set(cleanIds(d.gateIds));
    const { gates } = await this.load();
    const batch = this.db.batch();
    for (const gate of gates.filter((g) => ids.has(g.id))) {
      if (gate.source === 'web' && gate.origin === 'shared') batch.delete(this.overlay(gate.id));
      else batch.set(this.overlay(gate.id), { hidden: true }, { merge: true });
    }
    await batch.commit();
    await this.pruneSystems();
    return this.vault();
  }

  async restoreHidden() {
    const snap = await this.web().collection('gates').where('hidden', '==', true).get();
    const batch = this.db.batch();
    snap.docs.forEach((doc) => batch.update(doc.ref, { hidden: false }));
    await batch.commit();
    return this.vault();
  }

  private async pruneSystems() {
    const [systems, gates] = await Promise.all([
      this.web().collection('systems').where('origin', '==', 'shared').get(),
      this.web().collection('gates').get(),
    ]);
    const used = new Set(gates.docs.map((g) => (g.data() as GateOverlay).own?.systemId).filter(Boolean));
    await Promise.all(systems.docs.filter((s) => !used.has(s.id)).map((s) => s.ref.delete()));
  }

  async saveLists(d: Data) {
    const lists: WebList[] = cleanLists(d.lists);
    await this.state('main').set({ lists }, { merge: true });
    return { lists };
  }

  async saveOrder(d: Data) {
    await this.state('main').set({ order: cleanIds(d.order) }, { merge: true });
    return {};
  }

  // ---- Linking PalGate -------------------------------------------------

  async linkStart() {
    const uuid = randomUUID();
    await this.state('link').set({ uuid, at: Date.now() });
    // Exact text that PalGate's scanner expects, with the space after the colon.
    return { uuid, qr: `{"id": "${uuid}"}` };
  }

  /** Holds one long-poll. The browser calls again until `linked` is true. */
  async linkWait(d: Data) {
    const uuid = String(d.uuid ?? '');
    const link = await this.state('link').get();
    if (!uuid || link.get('uuid') !== uuid) throw fail('link.linkFailed');
    if (Date.now() - Number(link.get('at')) > 10 * 60_000) throw fail('link.linkFailed');
    if (link.get('done')) return { linked: true };
    const result = await secondaryInitAttempt(uuid, { timeoutMs: LINK_HOLD_MS });
    const credentials = credentialsFromLink(result.data);
    if (!credentials) return { linked: false };
    await this.addLinked(credentials);
    await this.state('link').set({ done: true }, { merge: true });
    return { linked: true };
  }

  async importAccount(d: Data) {
    const parsed = parseAccountExport(String(d.json ?? '').slice(0, 2000));
    const credentials = credentialsFromDoc(parsed as unknown as Data);
    if (!credentials) throw fail('link.needJson');
    try {
      await checkToken(credentials);
    } catch (e) {
      throw palGateFail(e);
    }
    await this.addLinked(credentials);
    return this.vault();
  }

  private async addLinked(credentials: PalGateCredentials) {
    const snap = await this.web().collection('systems').get();
    const fp = palgateFingerprint(credentials.phoneNumber, credentials.sessionToken);
    const same = snap.docs.find((s) => {
      const c = credentialsFromDoc(s.data());
      if (!c) return false;
      // A new scan of the same PalGate account replaces its older login.
      return (
        palgateFingerprint(c.phoneNumber, c.sessionToken) === fp ||
        (s.get('origin') === 'linked' && c.phoneNumber === credentials.phoneNumber)
      );
    });
    if (!same && snap.size >= MAX_WEB_SYSTEMS) throw fail('share.errTooManySystems');
    const ref = same?.ref ?? this.web().collection('systems').doc(`web_${randomBytes(8).toString('hex')}`);
    await ref.set({
      label: `PalGate · ${String(credentials.phoneNumber).slice(-4)}`,
      origin: 'linked',
      allowedDeviceIds: null,
      ...credentials,
      updatedAt: FieldValue.serverTimestamp(),
    });
    // The login is saved. If the catalog call fails, the Refresh button retries it.
    await this.refreshSystem(ref.id, credentials).catch((e) => console.error('catalog failed', e?.message));
  }

  async refresh() {
    const { systems } = await this.load();
    const mine = systems.filter((s) => s.source === 'web' && s.origin === 'linked');
    const results = await Promise.allSettled(mine.map((s) => this.refreshSystem(s.id, s.credentials)));
    const bad = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    return { ...(await this.vault()), warning: bad ? palGateFail(bad.reason).message : null };
  }

  private async refreshSystem(systemId: string, credentials: PalGateCredentials) {
    const devices = parseDevices(await getDevices(credentials));
    const { gates } = await this.load({ includeHidden: true });
    const byDevice = new Map(gates.map((g) => [palGateDeviceKey(g), g]));
    let room = MAX_WEB_GATES - gates.filter((g) => g.source === 'web').length;
    const batch = this.db.batch();
    for (const device of devices) {
      const have = byDevice.get(device.deviceId);
      if (have) {
        if (have.source === 'web' && have.origin === 'linked') {
          batch.set(this.overlay(have.id), { own: { name: device.name, systemId } }, { merge: true });
        }
        continue;
      }
      if (room-- <= 0) break;
      batch.set(
        this.overlay(device.deviceId),
        { own: { id: device.deviceId, deviceId: device.deviceId, name: device.name, systemId, origin: 'linked' } },
        { merge: true },
      );
    }
    await batch.commit();
  }

  /** Only a PalGate that was linked on the web. The phone's own link stays. */
  async unlink(d: Data) {
    const { systems } = await this.load();
    const sys = systems.find((s) => s.id === d.systemId && s.source === 'web' && s.origin === 'linked');
    if (!sys) throw fail('web.phoneSystemMsg');
    const rows = await this.web().collection('gates').get();
    const mine = rows.docs.filter((g) => (g.data() as GateOverlay).own?.systemId === sys.id);
    const fp = palgateFingerprint(sys.credentials.phoneNumber, sys.credentials.sessionToken);
    const outgoing = await this.db.collection('invites').where('fromUid', '==', this.me.uid).get();
    for (const inv of outgoing.docs) {
      if (inv.get('status') !== 'pending' && inv.get('status') !== 'accepted') continue;
      const packs = await this.packs(inv.id);
      // Match on the login alone: a phone link can share the same gates.
      const hit = inviteMatchesUnlinkedSystem({
        inviteDeviceIds: [],
        packFingerprints: packs.map((p) => palgateFingerprint(p.phoneNumber, p.sessionToken)),
        systemFingerprint: fp,
        systemDeviceIds: [],
      });
      if (hit) await this.revokeDoc(inv.id, true);
    }
    const batch = this.db.batch();
    mine.forEach((g) => batch.delete(g.ref));
    batch.delete(this.web().collection('systems').doc(sys.id));
    await batch.commit();
    return this.vault();
  }

  // ---- Sharing ---------------------------------------------------------

  private async packs(code: string): Promise<PalGateCredentials[]> {
    const snap = await this.db.collection('inviteCreds').doc(code).get();
    const d = snap.data();
    if (!d) return [];
    const rows = Array.isArray(d.packs) && d.packs.length > 0 ? (d.packs as Data[]) : [d];
    // Keep positions: a gate points at its pack by index.
    return rows.map((p) => credentialsFromDoc(p)).map((c) => c ?? { sessionToken: '', phoneNumber: 0, tokenType: 0 });
  }

  private async incoming() {
    if (!this.me.email) return [];
    const snap = await this.db
      .collection('invites')
      .where('toEmailLower', '==', this.me.email)
      .where('status', '==', 'pending')
      .get();
    return snap.docs
      .filter((d) => d.get('fromUid') !== this.me.uid && !expired(d.data()))
      .map((d) => publicInvite(d.id, d.data()));
  }

  async inviteList(d: Data) {
    const ids = new Set(cleanIds(d.deviceIds));
    const snap = await this.db.collection('invites').where('fromUid', '==', this.me.uid).get();
    return {
      invites: snap.docs
        .map((x) => publicInvite(x.id, x.data()))
        .filter((i) => (i.status === 'pending' || i.status === 'accepted') && i.gates.some((g) => ids.has(g.deviceId))),
    };
  }

  async inviteCreate(d: Data) {
    if (this.me.anonymous) throw fail('share.errNeedAccount');
    const ids = new Set(cleanIds(d.gateIds));
    const { gates, systems } = await this.load();
    const picked = gates.filter((g) => ids.has(g.id) && canShareGate(g));
    if (picked.length === 0) throw fail('share.errSelect');
    if (picked.length > INVITE_MAX_GATES) throw fail('share.errMaxGates', { count: INVITE_MAX_GATES });
    const toEmailLower = String(d.email ?? '').trim().toLowerCase() || null;
    if (toEmailLower && (toEmailLower.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmailLower))) {
      throw fail('share.errEmail');
    }
    const packs: PalGateCredentials[] = [];
    const payloads: SharedGatePayload[] = picked.map((g) => {
      const sys = systemForGate(g, systems);
      if (!sys) throw fail('share.errNoCreds', { name: g.nameOverride || g.name });
      const fp = palgateFingerprint(sys.credentials.phoneNumber, sys.credentials.sessionToken);
      let credIndex = packs.findIndex((p) => palgateFingerprint(p.phoneNumber, p.sessionToken) === fp);
      if (credIndex < 0) credIndex = packs.push(sys.credentials) - 1;
      if (packs.length > INVITE_MAX_PACKS) throw fail('share.errTooManySystems');
      return toShareGateMap({ ...g, systemLabel: sys.label, credIndex });
    });
    const code = bytesToInviteCode(randomBytes(16));
    const batch = this.db.batch();
    batch.create(this.db.collection('invites').doc(code), {
      fromUid: this.me.uid,
      fromName: (this.me.name || this.me.email || 'GateAuto user').slice(0, 80),
      toEmailLower,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000),
      acceptedByUid: null,
      acceptedAt: null,
      gate: payloads[0],
      gates: payloads,
    });
    batch.create(this.db.collection('inviteCreds').doc(code), { packs });
    await batch.commit();
    return { code };
  }

  private async invite(rawCode: unknown) {
    const code = normalizeInviteCode(String(rawCode ?? ''));
    if (!isValidInviteCode(code)) throw fail('systems.codeInvalid');
    const snap = await this.db.collection('invites').doc(code).get();
    const data = snap.data();
    if (!data) throw fail('share.errNoInvite');
    return { code, data, ref: snap.ref };
  }

  private assertUsable(data: Data) {
    if (data.fromUid === this.me.uid) throw fail('share.errOwnCode');
    if (data.status === 'revoked') throw fail('share.errRevoked');
    if (data.status === 'declined') throw fail('share.errDeclined');
    if (data.status === 'accepted' && data.acceptedByUid !== this.me.uid) throw fail('share.errUsed');
    if (data.status === 'pending' && expired(data)) throw fail('share.errExpired');
  }

  async invitePreview(d: Data) {
    await this.guardCodeGuessing();
    const { code, data } = await this.invite(d.code);
    this.assertUsable(data);
    return { invite: publicInvite(code, data) };
  }

  async inviteAccept(d: Data) {
    await this.guardCodeGuessing();
    const { code, data, ref } = await this.invite(d.code);
    this.assertUsable(data);
    const { gates } = await this.load({ includeHidden: true });
    const { toAdd, alreadyHave } = partitionInviteGates(inviteGateList(data), gates);
    const packs = await this.packs(code);
    if (toAdd.length > 0 && !packs.some((p) => p.sessionToken)) throw fail('share.errCredsGone');
    // Claim first, in a transaction: two people can type one code at the same time.
    await this.db.runTransaction(async (tx) => {
      const now = (await tx.get(ref)).data();
      if (!now) throw fail('share.errNoInvite');
      this.assertUsable(now);
      if (now.status !== 'pending') return;
      tx.update(ref, {
        status: 'accepted',
        acceptedByUid: this.me.uid,
        acceptedAt: FieldValue.serverTimestamp(),
      });
    });
    const batch = this.db.batch();
    const added: { pack: PalGateCredentials; label: string; gates: Data[] }[] = [];
    packs.forEach((pack, i) => {
      const mine = toAdd.filter((g) => g.credIndex === i);
      if (mine.length === 0 || !pack.sessionToken) return;
      const systemId = `web_${code}_${i}`;
      batch.set(this.web().collection('systems').doc(systemId), {
        label: mine[0].systemLabel || 'Shared',
        origin: 'shared',
        allowedDeviceIds: normalizeAllowedDeviceIds(mine.map((g) => g.deviceId)),
        ...pack,
        updatedAt: FieldValue.serverTimestamp(),
      });
      const rows = mine.map((g) => {
        const id = sharedGateId(code, g.deviceId);
        return {
          id,
          deviceId: g.deviceId,
          systemId,
          origin: 'shared',
          sharedInviteCode: code,
          sharedFromName: String(data.fromName ?? '').slice(0, 80) || null,
          name: g.nameOverride?.trim() || g.name || g.deviceId,
          lat: g.lat,
          lng: g.lng,
          radiusMeters: g.radiusMeters,
          cooldownMs: g.cooldownMs,
          holdEnabled: g.holdEnabled,
          holdMs: g.holdMs,
        };
      });
      rows.forEach((own) => batch.set(this.overlay(own.id), { own }));
      added.push({ pack, label: mine[0].systemLabel || 'Shared', gates: rows });
    });
    // Accepting again brings back a gate that was hidden here.
    for (const g of alreadyHave) {
      const have = gates.find((x) => palGateDeviceKey(x) === g.deviceId);
      if (have) batch.set(this.overlay(have.id), { hidden: false }, { merge: true });
    }
    await batch.commit();
    // The gates work here already, so a failed copy must not fail the accept.
    await this.copyToPhone(added).catch((e) => console.error('phone copy failed', e?.message));
    return this.vault();
  }

  /** Adds accepted gates where the phone app reads them at its next start, like acceptInvite there. */
  private async copyToPhone(added: { pack: PalGateCredentials; label: string; gates: Data[] }[]) {
    // Guests' gates stay on their phone only.
    if (this.me.anonymous || added.length === 0) return;
    const [gatesCol, systemsCol, secretsCol] = ['gates', 'systems', 'secrets'].map((c) => this.phone().collection(c));
    await this.db.runTransaction(async (tx) => {
      const [profile, gates, systems, secrets] = await Promise.all([
        tx.get(this.phone()), tx.get(gatesCol), tx.get(systemsCol), tx.get(secretsCol),
      ]);
      // The app was used but saved nothing here. Its phone may hold gates that never
      // synced, and the app drops those as soon as it finds anything in the cloud.
      if (profile.exists && gates.empty && systems.empty) return;
      const have = new Set(gates.docs.map((g) => palGateDeviceKey({ id: g.id, deviceId: g.get('deviceId') })));
      const known = secrets.docs.flatMap((d) => {
        const c = credentialsFromDoc(d.data());
        const system = systems.docs.find((x) => x.id === d.id);
        return c && system ? [{ fp: palgateFingerprint(c.phoneNumber, c.sessionToken), system }] : [];
      });
      const fresh = added
        .map((a) => ({ ...a, gates: a.gates.filter((g) => !have.has(String(g.deviceId))) }))
        .filter((a) => a.gates.length > 0);
      const plan = fresh.map((a) => {
        const fp = palgateFingerprint(a.pack.phoneNumber, a.pack.sessionToken);
        return { ...a, match: known.find((k) => k.fp === fp)?.system };
      });
      // Past its limits the app drops what comes last, which could be the person's own gate.
      if (gates.size + plan.reduce((n, a) => n + a.gates.length, 0) > PHONE_MAX_GATES) return;
      if (systems.size + plan.filter((a) => !a.match).length > PHONE_MAX_SYSTEMS) return;
      const stamp = { createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
      let sort = Math.max(-1, ...gates.docs.map((g) => Number(g.get('sortIndex')) || 0));
      for (const { pack, label, match, gates: rows } of plan) {
        const ids = normalizeAllowedDeviceIds(rows.map((g) => String(g.deviceId)));
        const systemId = match?.id ?? `sys_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
        if (!match) {
          tx.create(secretsCol.doc(systemId), { ...pack, ...stamp });
          tx.create(systemsCol.doc(systemId), { label: label.slice(0, 80), origin: 'shared', allowedDeviceIds: ids, ...stamp });
        } else if (match.get('origin') === 'shared') {
          tx.update(match.ref, {
            allowedDeviceIds: mergeAllowedDeviceIds(match.get('allowedDeviceIds'), ids),
            updatedAt: stamp.updatedAt,
          });
        }
        for (const g of rows) {
          tx.create(gatesCol.doc(docId(String(g.id))), { ...phoneGateDoc(g, systemId, ++sort), ...stamp });
        }
      }
    });
  }

  async inviteDecline(d: Data) {
    const { data, ref } = await this.invite(d.code);
    if (data.fromUid === this.me.uid) throw fail('share.errDeclineOwn');
    // Only the person the invite names may turn it down.
    if (!this.me.email || data.toEmailLower !== this.me.email) throw fail('share.errNoInvite');
    if (data.status === 'pending') {
      await ref.update({
        status: 'declined',
        acceptedByUid: this.me.uid,
        acceptedAt: FieldValue.serverTimestamp(),
      });
    }
    return this.vault();
  }

  async inviteRevoke(d: Data) {
    const { code, data } = await this.invite(d.code);
    if (data.fromUid !== this.me.uid) throw fail('share.errRevokeOther');
    if (data.status !== 'declined') await this.revokeDoc(code, false);
    return {};
  }

  private async revokeDoc(code: string, systemUnlinked: boolean) {
    await this.db.collection('invites').doc(code).update({ status: 'revoked', systemUnlinked });
    await this.db.collection('inviteCreds').doc(code).delete();
  }

  /** At most 10 invite codes a minute per account. */
  private async guardCodeGuessing() {
    const ref = this.state('codes');
    await this.db.runTransaction(async (tx) => {
      const now = Date.now();
      const tries = ((await tx.get(ref)).get('tries') as number[] | undefined ?? []).filter((t) => now - t < 60_000);
      if (tries.length >= 10) throw fail('web.tooFast');
      tx.set(ref, { tries: [...tries, now] });
    });
  }
}

function expired(data: Data): boolean {
  const at = data.expiresAt as Timestamp | undefined;
  return Boolean(at?.toMillis && at.toMillis() < Date.now());
}

function publicInvite(code: string, data: Data) {
  return {
    code,
    fromName: String(data.fromName ?? ''),
    toEmail: typeof data.toEmailLower === 'string' ? data.toEmailLower : null,
    status: String(data.status ?? 'pending'),
    gates: inviteGateList(data).map((g) => ({ deviceId: g.deviceId, name: g.nameOverride?.trim() || g.name || g.deviceId })),
  };
}

/** Same checks as parseLinkResponse in src/palgate/linking.ts, which needs native modules. */
export function credentialsFromLink(data: unknown): PalGateCredentials | null {
  if (!data || typeof data !== 'object') return null;
  const env = data as { err?: unknown; status?: unknown; user?: { id?: unknown; token?: unknown }; secondary?: unknown };
  if (env.err) return null;
  if (env.status !== undefined && String(env.status).toLowerCase() !== 'ok') return null;
  if (env.secondary === undefined || env.secondary === null || env.secondary === '') return null;
  return credentialsFromDoc({
    sessionToken: env.user?.token,
    phoneNumber: env.user?.id,
    tokenType: env.secondary,
  });
}

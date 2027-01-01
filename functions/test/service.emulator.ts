/**
 * Runs WebService against the Firestore emulator:
 *   npx firebase-tools emulators:exec --only firestore "npm --prefix functions run test:emulator"
 */
import './fake-palgate.cjs';
import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { WebService } from '../src/service';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Firestore emulator only');
const db = getFirestore(initializeApp({ projectId: 'demo-gateauto' }), 'gateauto');
db.settings({ ignoreUndefinedProperties: true });
const palgate = (globalThis as any).__palgate as { calls: Array<{ url: string; token: string }>; fail: boolean };

const as = (uid: string, over = {}) =>
  new WebService(db, { uid, email: `${uid}@x.co`, name: uid, anonymous: false, ...over });
const secret = { sessionToken: 'ab'.repeat(16), phoneNumber: 972501111111, tokenType: 2 };
const key = (k: string) => (e: any) => e?.details?.key === k;

async function dump(path: string): Promise<string> {
  const out: Record<string, unknown> = {};
  for (const col of await db.doc(path).listCollections()) {
    for (const d of (await col.get()).docs) out[d.ref.path] = d.data();
  }
  return JSON.stringify(out);
}

before(async () => {
  for (const c of ['users', 'webVault', 'invites', 'inviteCreds']) await db.recursiveDelete(db.collection(c));
});

async function seed(uid: string) {
  const u = db.doc(`users/${uid}`);
  await u.collection('systems').doc('s1').set({ label: 'Home', origin: 'linked', allowedDeviceIds: null });
  await u.collection('secrets').doc('s1').set(secret);
  await u.collection('gates').doc('G1').set({ deviceId: 'G1', name: 'Main', systemId: 's1', origin: 'linked', enabled: true, sortIndex: 1, lat: 32, lng: 34, radiusMeters: 60 });
  await u.collection('gates').doc('G2').set({ deviceId: 'G2', name: 'Back', systemId: 's1', origin: 'linked', enabled: false, sortIndex: 0 });
}
beforeEach(() => { palgate.calls.length = 0; palgate.fail = false; });

test('owner flow never changes the phone data and never returns tokens', async () => {
  await seed('owner');
  const start = await dump('users/owner');
  const me = as('owner');
  let v = await me.vault();
  assert.deepEqual(v.gates.map((g) => g.id), ['G2', 'G1']);

  await me.open({ gateId: 'G1' });
  assert.equal(palgate.calls.length, 1);
  assert.match(palgate.calls[0].url, /device\/G1\/open-gate\?outputNum=1/);
  assert.match(palgate.calls[0].token, /^21[0-9A-F]{44}$/);
  await assert.rejects(me.open({ gateId: 'G1' }), key('web.tooFast'));
  await assert.rejects(me.open({ gateId: 'nope' }), key('editor.notFound'));
  palgate.fail = true;
  await assert.rejects(me.open({ gateId: 'G2' }), /Gate is offline/);
  palgate.fail = false;

  v = await me.rename({ gateId: 'G1', name: 'Front' });
  assert.equal(v.gates.find((g) => g.id === 'G1')?.nameOverride, 'Front');
  await assert.rejects(me.pin({ gateId: 'G1', lat: 1, lng: 1 }), key('web.autoTitle'));
  v = await me.remove({ gateIds: ['G2'] });
  assert.equal(v.gates.length, 1);
  assert.equal(v.hidden, 1);
  v = await me.restoreHidden();
  assert.equal(v.gates.length, 2);

  // Link another PalGate on the web.
  const { uuid, qr } = await me.linkStart();
  assert.equal(qr, `{"id": "${uuid}"}`);
  await assert.rejects(me.linkWait({ uuid: 'other' }), key('link.linkFailed'));
  assert.deepEqual(await me.linkWait({ uuid }), { linked: true });
  v = await me.vault();
  assert.deepEqual(v.gates.filter((g) => g.source === 'web').map((g) => g.name).sort(), ['Beach house', 'In', 'Out']);
  v = await me.pin({ gateId: 'WEB1', lat: 32.1, lng: 34.8 });
  const web1 = v.gates.find((g) => g.id === 'WEB1');
  assert.equal(web1?.lat, 32.1);
  assert.equal(web1?.name, 'Beach house');
  await me.open({ gateId: 'DUO:2' });
  assert.match(palgate.calls.at(-1)!.url, /device\/DUO\/open-gate\?outputNum=2/);
  await assert.rejects(me.unlink({ systemId: 's1' }), key('web.phoneSystemMsg'));
  v = await me.unlink({ systemId: v.systems.find((s) => s.source === 'web')!.id });
  assert.equal(v.gates.length, 2);

  const everything = JSON.stringify(v);
  assert.ok(!everything.includes('ab'.repeat(16)) && !everything.includes('cd'.repeat(16)));
  assert.equal(await dump('users/owner'), start, 'phone data must be byte for byte the same');
});

test('sharing: create, accept once, open, revoke', async () => {
  await seed('dad');
  const dad = as('dad');
  const { code } = await dad.inviteCreate({ gateIds: ['G1'], email: 'kid@x.co' });
  const doc = (await db.doc(`invites/${code}`).get()).data()!;
  assert.equal(doc.gate.bluetooth.required, false);
  assert.equal(doc.status, 'pending');
  await assert.rejects(dad.inviteAccept({ code }), key('share.errOwnCode'));
  await assert.rejects(as('guest', { anonymous: true }).inviteCreate({ gateIds: ['G1'] }), key('share.errNeedAccount'));

  const kid = as('kid');
  assert.equal((await kid.vault()).incoming.length, 1);
  let v = await kid.inviteAccept({ code: code.toLowerCase() });
  assert.deepEqual(v.gates.map((g) => g.id), [`share:${code}:G1`]);
  assert.equal(v.incoming.length, 0);
  await assert.rejects(as('stranger').inviteAccept({ code }), key('share.errUsed'));
  await kid.open({ gateId: `share:${code}:G1` });
  assert.equal(palgate.calls.length, 1);

  await dad.inviteRevoke({ code });
  assert.equal((await kid.vault()).gates[0].shareDisabled, false, 'a plain revoke keeps accepted copies, like the app');
  await db.doc(`invites/${code}`).update({ systemUnlinked: true });
  await assert.rejects(kid.open({ gateId: `share:${code}:G1` }), key('gates.shareDisabled'));
  v = await kid.remove({ gateIds: [`share:${code}:G1`] });
  assert.equal(v.gates.length, 0);
});

test('an accepted gate is added to the phone, next to what is there', async () => {
  await seed('sis');
  const send = async (gateIds: string[]) => (await as('sis').inviteCreate({ gateIds })).code;
  const col = async (uid: string, c: string) => (await db.collection(`users/${uid}/${c}`).get()).docs;

  // Never used the app. Two codes with one login become one system, as in the app.
  const neo = as('neo');
  const first = await send(['G1']);
  await neo.inviteAccept({ code: first });
  await neo.inviteAccept({ code: await send(['G2']) });
  const [sys, ...more] = await col('neo', 'systems');
  assert.equal(more.length, 0);
  assert.deepEqual(sys.get('allowedDeviceIds'), ['G1', 'G2']);
  assert.equal((await db.doc(`users/neo/secrets/${sys.id}`).get()).get('phoneNumber'), secret.phoneNumber);
  const rows = (await col('neo', 'gates')).map((g) => g.data()).sort((a, b) => a.sortIndex - b.sortIndex);
  assert.deepEqual(rows.map((g) => [g.deviceId, g.systemId, g.enabled, g.sortIndex]), [['G1', sys.id, false, 0], ['G2', sys.id, false, 1]]);
  let v = await neo.vault();
  assert.deepEqual(v.gates.map((g) => g.source), ['phone', 'phone']);
  assert.equal(v.systems.length, 1);
  await neo.open({ gateId: `share:${first}:G1` });

  // A running app saves its own list over ours: the site still has both gates.
  for (const c of ['gates', 'systems', 'secrets']) await db.recursiveDelete(db.collection(`users/neo/${c}`));
  v = await neo.vault();
  assert.deepEqual(v.gates.map((g) => g.source), ['web', 'web']);

  // Has gates of their own: every old document stays as it was.
  await seed('ben');
  await db.doc('users/ben/gates/G1').delete();
  await db.doc('users/ben').set({ displayName: 'Ben' });
  await db.doc('users/ben/secrets/s1').update({ phoneNumber: 972502222222 });
  const old = JSON.parse(await dump('users/ben'));
  await as('ben').inviteAccept({ code: await send(['G1']) });
  const now = JSON.parse(await dump('users/ben'));
  for (const path of Object.keys(old)) assert.deepEqual(now[path], old[path], path);
  assert.equal(Object.keys(now).length, Object.keys(old).length + 3);

  // Used the app, but nothing is saved here: its phone may hold gates we can't see.
  await db.doc('users/old').set({ displayName: 'Old' });
  assert.equal((await as('old').inviteAccept({ code: await send(['G1']) })).gates.length, 1);
  assert.equal((await col('old', 'gates')).length, 0);

  // Full list, and guests: the gate works on the site only.
  for (let i = 0; i < 24; i++) await db.doc(`users/full/gates/X${i}`).set({ deviceId: `X${i}` });
  await as('full').inviteAccept({ code: await send(['G1']) });
  assert.equal((await col('full', 'gates')).length, 24);
  await as('anon', { anonymous: true }).inviteAccept({ code: await send(['G1']) });
  assert.equal((await col('anon', 'gates')).length, 0);
});

test('expired codes, wrong people and code guessing are refused', async () => {
  await seed('mum');
  const mum = as('mum');
  const { code } = await mum.inviteCreate({ gateIds: ['G2'] });
  await assert.rejects(as('x1').inviteDecline({ code }), key('share.errNoInvite'));
  await assert.rejects(as('x1').inviteRevoke({ code }), key('share.errRevokeOther'));
  await db.doc(`invites/${code}`).update({ expiresAt: Timestamp.fromMillis(1) });
  await assert.rejects(as('x1').inviteAccept({ code }), key('share.errExpired'));
  const guesser = as('guesser');
  for (let i = 0; i < 10; i++) await assert.rejects(guesser.invitePreview({ code: '22222222' }), key('share.errNoInvite'));
  await assert.rejects(guesser.invitePreview({ code: '22222222' }), key('web.tooFast'));
});

test('one person cannot reach the gates of another', async () => {
  await seed('a1');
  await assert.rejects(as('b1').open({ gateId: 'G1' }), key('editor.notFound'));
  assert.equal(palgate.calls.length, 0);
});

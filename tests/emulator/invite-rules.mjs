/**
 * Invite rules, with the same calls the phone app makes (src/share/invites.ts):
 *   npx firebase-tools emulators:exec --project demo-gateauto --only firestore "node tests/emulator/invite-rules.mjs"
 */
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, query, serverTimestamp,
  setLogLevel, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';

setLogLevel('silent');
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const apps = [];
function as(uid, token) {
  const app = initializeApp({ projectId: 'demo-gateauto', apiKey: 'x' }, uid + apps.length);
  apps.push(app);
  const db = getFirestore(app, 'gateauto');
  connectFirestoreEmulator(db, host, Number(port), {
    mockUserToken: { sub: uid, firebase: { sign_in_provider: 'password', identities: {} }, ...token },
  });
  return db;
}
after(() => Promise.all(apps.map(deleteApp)));
const denied = (p) => assert.rejects(p, (e) => e.code === 'permission-denied');
const DAY = 86_400_000;
const owner = as('owner', { email: 'o@x.co' });
const friend = as('friend', { email: 'F@x.co', email_verified: true });
const imposter = as('imposter', { email: 'f@x.co', email_verified: false });
const other = as('other', { email: 'z@x.co' });
const guest = as('guest', { firebase: { sign_in_provider: 'anonymous', identities: {} } });
const incoming = (db) => getDocs(query(collection(db, 'invites'), where('toEmailLower', '==', 'f@x.co'), where('status', '==', 'pending')));
const accept = (db, code, uid) => updateDoc(doc(db, 'invites', code), { status: 'accepted', acceptedByUid: uid, acceptedAt: serverTimestamp() });

async function invite(code, toEmailLower, days) {
  const batch = writeBatch(owner);
  const gate = { deviceId: 'G', name: 'Main', credIndex: 0 };
  batch.set(doc(owner, 'invites', code), {
    fromUid: 'owner', fromName: 'O', toEmailLower, status: 'pending', createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + days * DAY), acceptedByUid: null, acceptedAt: null, gate, gates: [gate],
  });
  batch.set(doc(owner, 'inviteCreds', code), { packs: [{ sessionToken: 'ab', phoneNumber: 1, tokenType: 2 }] });
  await batch.commit();
}

test('only the verified address finds an email invite', async () => {
  await invite('AAAAAAAA', 'f@x.co', 7);
  assert.equal((await incoming(friend)).size, 1);
  await denied(incoming(imposter));
  await denied(incoming(other));
  await denied(incoming(guest));
});

test('a code still works: preview, login, accept, then only the people in it', async () => {
  await invite('BBBBBBBB', null, 7);
  for (const db of [guest, imposter]) assert((await getDoc(doc(db, 'invites', 'BBBBBBBB'))).exists());
  assert((await getDoc(doc(guest, 'inviteCreds', 'BBBBBBBB'))).exists());
  await accept(guest, 'BBBBBBBB', 'guest');
  assert((await getDoc(doc(guest, 'inviteCreds', 'BBBBBBBB'))).exists());
  assert.equal((await getDocs(query(collection(guest, 'invites'), where('acceptedByUid', '==', 'guest')))).size, 1);
  await denied(getDoc(doc(other, 'inviteCreds', 'BBBBBBBB')));
  await denied(accept(other, 'BBBBBBBB', 'other'));
});

test('an expired code shows as expired, but gives no login', async () => {
  await invite('CCCCCCCC', null, -1);
  assert((await getDoc(doc(other, 'invites', 'CCCCCCCC'))).exists());
  await denied(getDoc(doc(other, 'inviteCreds', 'CCCCCCCC')));
  await denied(accept(other, 'CCCCCCCC', 'other'));
});

test('the owner can list and revoke; the friend can decline', async () => {
  assert.equal((await getDocs(query(collection(owner, 'invites'), where('fromUid', '==', 'owner')))).size, 3);
  await updateDoc(doc(owner, 'invites', 'BBBBBBBB'), { status: 'revoked', systemUnlinked: false });
  await deleteDoc(doc(owner, 'inviteCreds', 'BBBBBBBB'));
  await updateDoc(doc(friend, 'invites', 'AAAAAAAA'), { status: 'declined', acceptedByUid: 'friend', acceptedAt: serverTimestamp() });
  await denied(getDoc(doc(friend, 'inviteCreds', 'AAAAAAAA')));
});

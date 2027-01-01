import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  cleanLists, credentialsFromDoc, docId, gateFromDoc, mergeGates, nextRate, parseDevices, systemForGate,
} from '../src/logic';
import type { GateOverlay, SystemRow } from '../src/types';

const creds = { sessionToken: 'ab'.repeat(16), phoneNumber: 972500000000, tokenType: 2 };
const sys = (over: Partial<SystemRow>): SystemRow => ({
  id: 's1', label: 'P', origin: 'linked', allowedDeviceIds: null, source: 'phone', credentials: creds, ...over,
});
const phone = [
  gateFromDoc('A', { deviceId: 'A', name: 'Main', systemId: 's1', enabled: true, lastOpenedAt: 5 }, 'phone'),
  gateFromDoc('B', { deviceId: 'B', name: 'Back', systemId: 's1' }, 'phone'),
];

test('web names, hidden marks and order sit on top of the phone rows', () => {
  const overlays = new Map<string, GateOverlay>([
    ['A', { nameOverride: 'Mine', lastOpenedAt: 9, lastResult: 'opened' }],
    ['C', { own: { id: 'C', deviceId: 'C', name: 'Web', enabled: true } }],
  ]);
  const rows = mergeGates(phone, overlays, ['C', 'B']);
  assert.deepEqual(rows.map((g) => g.id), ['C', 'B', 'A']);
  assert.equal(rows[2].nameOverride, 'Mine');
  assert.equal(rows[2].lastOpenedAt, 9);
  assert.equal(rows[2].enabled, true);
  assert.equal(rows[0].source, 'web');
  assert.equal(rows[0].enabled, false, 'a web gate never claims Auto-open');
  assert.equal(phone[0].nameOverride, null, 'input is untouched');
  assert.equal(mergeGates(phone, new Map([['A', { hidden: true }]]), []).length, 1);
});

test('a web copy steps aside once the phone has the same gate', () => {
  const overlays = new Map<string, GateOverlay>([
    [docId('share:CODE:A'), { own: { id: 'share:CODE:A', deviceId: 'A', name: 'Dup', origin: 'shared' } }],
  ]);
  assert.deepEqual(mergeGates(phone, overlays, []).map((g) => g.id), ['A', 'B']);
});

test('a shared login opens only the gates that were shared', () => {
  const shared = sys({ id: 'x', origin: 'shared', allowedDeviceIds: ['A'] });
  const row = (deviceId: string, systemId: string | null) =>
    gateFromDoc(deviceId, { deviceId, systemId, origin: 'shared' }, 'phone');
  assert.equal(systemForGate(row('A', 'x'), [shared])?.id, 'x');
  assert.equal(systemForGate(row('Z', 'x'), [shared]), null);
  assert.equal(systemForGate(row('A', null), [shared, sys({})]), null, 'never falls back to your own login');
  assert.equal(systemForGate(phone[0], [sys({})])?.id, 's1');
});

test('open limit: 2 seconds per gate, 20 a minute', () => {
  const a = nextRate(undefined, 'A', 1_000_000);
  assert.ok(a);
  assert.equal(nextRate(a, 'A', 1_001_000), null);
  assert.ok(nextRate(a, 'B', 1_001_000));
  assert.ok(nextRate(a, 'A', 1_002_500));
  assert.equal(nextRate({ opens: Array(20).fill(1_000_000), last: {} }, 'C', 1_010_000), null);
  assert.ok(nextRate({ opens: Array(20).fill(1_000_000), last: {} }, 'C', 1_070_000));
});

test('credentials and lists are validated', () => {
  assert.ok(credentialsFromDoc(creds));
  assert.equal(credentialsFromDoc({ ...creds, sessionToken: 'zz' }), null);
  assert.equal(credentialsFromDoc({ ...creds, tokenType: 7 }), null);
  assert.deepEqual(
    cleanLists([{ id: '1', name: 'Home', gateIds: ['A', 'A', 'B'] }, { id: '2', gateIds: ['A'] }, null]),
    [{ id: '1', name: 'Home', gateIds: ['A', 'B'], expanded: true }],
  );
});

test('parses single and multi output devices', () => {
  assert.deepEqual(
    parseDevices({ devices: [{ id: 'X', name1: 'One' }, { id: 'Y', name1: 'L', name2: 'R', output1: true, output2: true }] }),
    [{ deviceId: 'X', name: 'One' }, { deviceId: 'Y:1', name: 'L' }, { deviceId: 'Y:2', name: 'R' }],
  );
});

test('the phone tree is only read, and only copyToPhone may add to it', () => {
  // A Windows checkout has \r\n.
  const src = readFileSync(new URL('../src/service.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = src.indexOf('private async copyToPhone');
  const end = src.indexOf('\n  }\n', start);
  assert.ok(start > 0 && end > start);
  const copy = src.slice(start, end);
  const uses = (src.slice(0, start) + src.slice(end)).split('\n').filter((l) => l.includes('this.phone()'));
  assert.equal(uses.length, 3);
  assert.ok(uses.every((l) => /\.get\(\),$/.test(l.trim())));
  assert.equal(src.match(/collection\('users'\)/g)?.length, 1);
  // It adds documents, and only widens the device list of a shared login that is already there.
  assert.ok(!/tx\.(set|delete)|batch/.test(copy));
  assert.equal(copy.match(/tx\.update/g)?.length, 1);
});

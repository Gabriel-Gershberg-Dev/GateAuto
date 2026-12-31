/**
 * Owner tool: accept an email invite on the web for the person it is addressed to.
 *   npx tsx scripts/accept-for.ts <uid> <email> <code> [<code>...] [--write]
 * Without --write it only checks. It runs the same code as tapping Accept on the site,
 * writes only to webVault/{uid} and the invite, and never prints a PalGate login.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { WebService } from '../src/service';

const write = process.argv.includes('--write');
const [uid, rawEmail, ...codes] = process.argv.slice(2).filter((a) => a !== '--write');
const db = getFirestore(initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? 'gateauto-app' }), 'gateauto');
db.settings({ ignoreUndefinedProperties: true });

async function main() {
  const email = String(rawEmail ?? '').trim().toLowerCase();
  if (!uid || !email.includes('@') || codes.length === 0) throw new Error('Usage: <uid> <email> <code>... [--write]');
  const me = new WebService(db, { uid, email, name: null, anonymous: false });
  for (const code of codes) {
    const inv = (await db.doc(`invites/${code}`).get()).data();
    const creds = (await db.doc(`inviteCreds/${code}`).get()).exists;
    const ok = inv?.status === 'pending' && inv.toEmailLower === email && inv.expiresAt?.toMillis() > Date.now() && creds;
    console.log(`…${code.slice(-3)}: ${ok ? 'ready' : 'NOT usable'}`);
    if (!ok) throw new Error('Stopped before any change');
  }
  if (!write) return console.log('Check only, nothing written');
  for (const code of codes) await me.inviteAccept({ code });
  const { gates } = await new WebService(db, { uid, email: null, name: null, anonymous: false }).vault();
  console.log('Gates now:', gates.map((g) => g.name).join(', '));
}
main().then(() => process.exit(0), (e) => { console.error(e?.details?.key ?? e.message); process.exit(1); });

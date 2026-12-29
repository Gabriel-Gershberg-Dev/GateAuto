import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { WebService } from './service';

const app = initializeApp();
/** Named database, same as FIRESTORE_DATABASE_ID in src/firebase/config.ts. */
const db = getFirestore(app, 'gateauto');
db.settings({ ignoreUndefinedProperties: true });

const ACTIONS = [
  'vault', 'refresh', 'open', 'rename', 'pin', 'remove', 'restoreHidden', 'saveLists', 'saveOrder',
  'linkStart', 'linkWait', 'importAccount', 'unlink',
  'inviteList', 'inviteCreate', 'invitePreview', 'inviteAccept', 'inviteDecline', 'inviteRevoke',
] as const;

/** One callable for the whole web app, so there is one cold start to pay. */
export const gateautoWeb = onCall(
  {
    region: 'me-west1',
    timeoutSeconds: 90,
    memory: '256MiB',
    concurrency: 40,
    maxInstances: 4,
    cors: [
      'https://gateauto-app.web.app',
      'https://gateauto-app.firebaseapp.com',
      /^http:\/\/localhost(:\d+)?$/,
    ],
  },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'share.errSignIn', { key: 'share.errSignIn' });
    const data = (req.data ?? {}) as Record<string, unknown>;
    const action = ACTIONS.find((a) => a === data.action);
    if (!action) throw new HttpsError('invalid-argument', 'Unknown action');
    const t = req.auth.token;
    const service = new WebService(db, {
      uid: req.auth.uid,
      // Only a proven address may see invites sent to it. Anyone can sign up with a friend's email.
      email: typeof t.email === 'string' && t.email_verified === true ? t.email.trim().toLowerCase() : null,
      name: typeof t.name === 'string' ? t.name : null,
      // A guest who upgraded can still hold an older token. Same test as firestore.rules.
      anonymous:
        t.firebase?.sign_in_provider === 'anonymous' &&
        !t.firebase?.identities?.['google.com'] &&
        !t.firebase?.identities?.email,
    });
    try {
      return await service[action](data);
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      console.error(action, e);
      throw new HttpsError('internal', 'Something went wrong');
    }
  },
);

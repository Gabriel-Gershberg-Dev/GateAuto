import { initializeApp, type FirebaseApp } from 'firebase/app';
import { browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, type Auth } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type HttpsCallable } from 'firebase/functions';

/** Same project as src/firebase/config.ts. These are public ids, not secrets. */
const config = {
  authDomain: 'gateauto-app.firebaseapp.com',
  projectId: 'gateauto-app',
  storageBucket: 'gateauto-app.firebasestorage.app',
  messagingSenderId: '312116795772',
  appId: '1:312116795772:web:7bef8b25c0b4664c90acf9',
};
const emulators = import.meta.env.VITE_EMULATORS === '1';

/** Firebase Hosting serves the key, so it doesn't have to be in the repository. */
async function apiKey(): Promise<string> {
  if (emulators) return 'demo-key';
  if (import.meta.env.VITE_FIREBASE_API_KEY) return import.meta.env.VITE_FIREBASE_API_KEY;
  const res = await fetch('/__/firebase/init.json');
  if (!res.ok) throw new Error('No Firebase config');
  const key = ((await res.json()) as { apiKey?: string }).apiKey;
  if (!key) throw new Error('No Firebase key');
  return key;
}

export let app: FirebaseApp;
export let auth: Auth;
export let gateautoWeb: HttpsCallable<Record<string, unknown>, unknown>;

export async function startFirebase() {
  app = initializeApp({ ...config, ...(emulators ? { projectId: 'demo-gateauto' } : {}), apiKey: await apiKey() });
  auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  const functions = getFunctions(app, 'me-west1');
  if (emulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
  // The link call holds for up to 50 seconds on the server.
  gateautoWeb = httpsCallable(functions, 'gateautoWeb', { timeout: 80_000 });
}

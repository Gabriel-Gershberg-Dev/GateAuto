# GateAuto on the web

The app's gates, sharing and linking in a browser. Auto-open is shown but locked, because a website can't notice an arrival.

- `web/`: the site (React, Vite). It reuses the words in `src/i18n/locales`; web-only wording is in `web/src/strings.ts`.
- `functions/`: one callable, `gateautoWeb`, in `me-west1`. It talks to PalGate, so PalGate tokens never reach the browser.

## Where data lives

| Path (Firestore database `gateauto`) | Written by | Web |
| --- | --- | --- |
| `users/{uid}/**` | Phone app, which rewrites the whole tree | Reads only |
| `webVault/{uid}/**` | The function only. `firestore.rules` denies clients | Names, order, lists, hidden gates, web-linked PalGate |
| `invites`, `inviteCreds` | Both, in the same shape | Shared |

Never write `users/{uid}` from the web: the phone would overwrite it, or lose its own data.

## Run it on your computer

```bash
npm ci && npm --prefix functions ci && npm --prefix web ci   # once
npm --prefix functions run build
NODE_OPTIONS="--require $PWD/functions/test/fake-palgate.cjs" \
  npx firebase-tools emulators:start --project demo-gateauto --only auth,firestore,functions
VITE_EMULATORS=1 npm --prefix web run dev                    # in a second terminal
```

The fake PalGate answers every call, so no real gate opens.

## Checks

```bash
npm --prefix web run build
npm --prefix functions run typecheck && npm --prefix functions test
npx firebase-tools emulators:exec --project demo-gateauto --only firestore "npm --prefix functions run test:emulator"
```

## Go live

```bash
npx firebase-tools deploy --project gateauto-app --only functions:web,hosting
```

Run `npm ci` in the repository root first, because the function is built from the app's own PalGate code. Always keep the `--only` part: without it, Firebase rules and other live settings are deployed too. The site is served at https://gateauto-app.web.app.

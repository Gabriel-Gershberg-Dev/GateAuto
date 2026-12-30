import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * The built page may only run its own code and talk to these hosts, so injected
 * code has nowhere to send data. It is in the page and not a Hosting header,
 * because Firebase's own sign-in pages on this site need different rules.
 * Name each Google host: *.googleapis.com would include storage that anyone can own.
 */
const emulators = process.env.VITE_EMULATORS === '1' ? ' http://127.0.0.1:9099 http://127.0.0.1:5001' : '';
const policy = [
  "default-src 'none'",
  "script-src 'self' https://apis.google.com https://maps.googleapis.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: https://tile.openstreetmap.org https://maps.googleapis.com https://khms0.googleapis.com https://khms1.googleapis.com https://streetviewpixels-pa.googleapis.com https://maps.gstatic.com https://www.gstatic.com https://lh3.ggpht.com",
  "manifest-src 'self'",
  `connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://me-west1-gateauto-app.cloudfunctions.net https://maps.googleapis.com https://maps.gstatic.com https://streetviewpixels-pa.googleapis.com data: blob:${emulators}`,
  `frame-src https://gateauto-app.firebaseapp.com${emulators}`,
  "worker-src blob:",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');
const contentPolicy: Plugin = {
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
};

export default defineConfig({
  plugins: [react(), contentPolicy],
  // The language files come from the phone app, one folder up.
  server: { port: 5173, fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
});

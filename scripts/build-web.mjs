/* =====================================================================
   scripts/build-web.mjs — copies ONLY the website files into www/.
   Capacitor packs whatever is inside www/ into the Android app.
   (sw.js is left out on purpose: the app files are already inside the APK.)
   Run:  npm run build:web
   ===================================================================== */
import { cpSync, rmSync, mkdirSync } from 'node:fs';

const FILES = ['index.html', 'manifest.webmanifest', 'css', 'js', 'icons'];

rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const f of FILES) cpSync(f, `www/${f}`, { recursive: true });
console.log('Copied to www/:', FILES.join(', '));

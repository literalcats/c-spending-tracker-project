/* Quick safety-net tests for the "pure" logic (no browser needed).
   Run with:  npm test   — if a change breaks the math, this tells you. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { buildTransaction } from '../js/models.js';
import { totals, balanceUpTo, byWeek, budgetStatus, projection, compareMonths, spentByCategory, shiftMonth, goalProgress } from '../js/calc.js';
import { parseBackup } from '../js/exporter.js';
import { buildXlsx } from '../js/xlsx.js';

import * as _fs from 'node:fs';
const require_fs = () => _fs;
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log('  ok -', name); };
const tx = (type, amount, date, category = 'food') => buildTransaction({ type, amount, date, category }).value;

await test('rejects bad transactions', () => {
  assert.equal(buildTransaction({ type: 'expense', amount: -5, date: '2026-10-01' }).ok, false);
  assert.equal(buildTransaction({ type: 'expense', amount: 5, date: '2026-02-30' }).ok, false);
  assert.equal(buildTransaction({ type: 'nope', amount: 5, date: '2026-10-01' }).ok, false);
  assert.equal(buildTransaction({ type: 'expense', amount: 5, date: '2026-10-01', category: 'zzz' }).value.category, 'other');
  assert.equal(buildTransaction({ type: 'expense', amount: 5, date: '2026-10-01', category: 'c_pets1234' }).value.category, 'other', 'unknown custom id falls back');
  assert.equal(buildTransaction({ type: 'expense', amount: 5, date: '2026-10-01', category: 'c_pets1234' }, null, [{ id: 'c_pets1234', label: 'Pets', kind: 'expense', color: '#2ECC71' }]).value.category, 'c_pets1234');
});

const data = [
  tx('income', 1000, '2026-09-15', 'allowance'), tx('expense', 200, '2026-09-20'),
  tx('income', 500, '2026-10-01', 'allowance'), tx('expense', 100.1, '2026-10-02'),
  tx('expense', 50.2, '2026-10-08', 'fun'),
];

await test('totals + carry-over balance (no float drift)', () => {
  assert.deepEqual(totals(data.filter((t) => t.date.startsWith('2026-10'))), { income: 500, expense: 150.3, net: 349.7 });
  assert.equal(balanceUpTo(data, '2026-09'), 800);
  assert.equal(balanceUpTo(data, '2026-10'), 1149.7);
});
await test('category + week breakdown', () => {
  assert.equal(spentByCategory(data)[0].id, 'food');
  const w = byWeek(data, '2026-10');
  assert.equal(w[0].label, '1–4');
  assert.equal(w.reduce((n, x) => n + x.expense, 0).toFixed(2), '150.30');
});
await test('budget flags', () => {
  assert.equal(budgetStatus(50, 100).state, 'ok');
  assert.equal(budgetStatus(80, 100).state, 'warn');
  assert.equal(budgetStatus(101, 100).state, 'over');
  assert.equal(budgetStatus(5, 0).state, 'none');
});
await test('projection + goal + compare + shiftMonth', () => {
  assert.equal(projection(data, '2026-10', '2026-10-10', 0).mode, 'now');
  assert.equal(projection(data, '2026-09', '2026-10-10', 0).mode, 'past');
  assert.equal(goalProgress(500, { amount: 1000 }).ratio, 0.5);
  assert.equal(compareMonths(data, '2026-09', '2026-10').a.expense, 200);
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});
await test('import validation', () => {
  assert.equal(parseBackup('not json').ok, false);
  assert.equal(parseBackup('{"app":"other"}').ok, false);
  const r = parseBackup(JSON.stringify({ app: 'spending-tracker', version: 1, transactions: [data[0], { bad: 1 }] }));
  assert.equal(r.ok, true); assert.equal(r.transactions.length, 1); assert.equal(r.skipped, 1);
});
await test('xlsx builds', async () => {
  const blob = buildXlsx([['Date', 'Amount'], ['2026-10-01', 12.5], ['=evil<&>', 1]]);
  writeFileSync('/tmp/test.xlsx', Buffer.from(await blob.arrayBuffer()));
});
await test('every screen renders without undefined/NaN', async () => {
  const views = (await import('../js/views/index.js')).default;
  const { DEFAULT_SETTINGS } = await import('../js/config.js');
  for (const settings of [DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, budget: { dailyLimit: 10, categoryLimits: { food: 5 } }, goal: { label: '<b>x</b>', amount: 2000 },
      customCategories: [{ id: 'c_pets1234', label: '<i>Pets</i>', kind: 'expense', color: '#2ECC71' }],
      recurring: [{ id: 'r1', name: '<u>Netflix</u>', amount: 399, kind: 'subscription', frequency: 'monthly', category: 'bills', start: '2026-10-05', nextDue: '2026-11-05', createdAt: 1 }] }]) {
    for (const transactions of [[], data]) {
      const state = { transactions, settings, month: '2026-10' };
      for (const v of views) {
        const html = v.render(state);
        assert.ok(!/undefined|NaN|\[object/.test(html), `${v.id} contains bad text`);
        assert.ok(!html.includes('<b>x</b>') && !html.includes('<i>Pets</i>') && !html.includes('<u>Netflix</u>'), `${v.id} did not escape user text`);
        for (const period of ['day', 'week', 'year']) {
          const h = v.render({ ...state, period, day: '2026-10-08' });
          assert.ok(!/undefined|NaN|\[object/.test(h), `${v.id} (${period}) contains bad text`);
        }
      }
    }
  }
});
await test('sw.js caches every app file (no forgotten files)', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const walk = (dir) => readdirSync(new URL(dir, import.meta.url)).flatMap((f) =>
    statSync(new URL(dir + f, import.meta.url)).isDirectory() ? walk(dir + f + '/') : [dir.replace('../', '') + f]);
  for (const file of [...walk('../js/'), 'css/styles.css']) {
    assert.ok(sw.includes(`'${file}'`), `${file} is missing from APP_FILES in sw.js`);
  }
});
await test('layer rules: calc/models/config stay pure', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['calc', 'models', 'config', 'xlsx']) {
    const src = readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8');
    assert.ok(!/from '\.\/(ui|views|db|store)/.test(src), `${f}.js must not import UI, views, db or store`);
    assert.ok(!/\bdocument\b|\bwindow\b|indexedDB/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')), `${f}.js must not touch the browser`);
  }
});

/* ---------- Hardening tests (one block per fix) ---------- */
const models = await import('../js/models.js');
const calc = await import('../js/calc.js');
const { collectHandlers } = await import('../js/handlers.js');
const allViews = (await import('../js/views/index.js')).default;
const { DEFAULT_SETTINGS: DEFAULTS, BACKUP_REMIND_DAYS } = await import('../js/config.js');
globalThis.document = { getElementById: () => null }; // toast() needs a page; this stub makes it a no-op

await test('FIX 1a: backup reminder rule', () => {
  const DAY = 86400000, now = Date.now();
  const old = [{ ...data[0], createdAt: now - 20 * DAY }];
  const fresh = [{ ...data[0], createdAt: now - 2 * DAY }];
  assert.equal(calc.backupReminder([], 0, now, 14), null);                        // no data, no nag
  assert.equal(calc.backupReminder(fresh, 0, now, 14), null);                     // new user, not yet
  assert.deepEqual(calc.backupReminder(old, 0, now, 14), { days: 20, never: true });
  assert.equal(calc.backupReminder(old, now - DAY, now, 14), null);               // backed up yesterday
  assert.deepEqual(calc.backupReminder(old, now - 15 * DAY, now, 14), { days: 15, never: false });
  assert.equal(calc.backupReminder(Array(300000).fill(old[0]), 0, now, 14).days, 20); // no spread-argument crash
  const html = allViews.find((v) => v.id === 'dashboard').render({ transactions: old, settings: DEFAULTS, month: '2026-10' });
  assert.ok(html.includes('Back up now'), 'dashboard shows the reminder');
  assert.ok(!allViews.find((v) => v.id === 'dashboard').render({ transactions: fresh, settings: DEFAULTS, month: '2026-10' }).includes('Back up now'));
  assert.ok(BACKUP_REMIND_DAYS > 0);
});

await test('FIX 1b: persistence request', async () => {
  const { requestPersistence } = await import('../js/db.js');
  Object.defineProperty(globalThis.navigator, 'storage', { value: { persist: async () => true }, configurable: true });
  assert.equal(await requestPersistence(), true);
  Object.defineProperty(globalThis.navigator, 'storage', { value: { persist: async () => { throw new Error('x'); } }, configurable: true });
  assert.equal(await requestPersistence(), false);   // errors are swallowed
  Object.defineProperty(globalThis.navigator, 'storage', { value: undefined, configurable: true });
  assert.equal(await requestPersistence(), false);   // unsupported browser
});

await test('FIX 2: compare months are validated and escaped', () => {
  const reports = allViews.find((v) => v.id === 'reports');
  const render = () => reports.render({ transactions: [], settings: DEFAULTS, month: '2026-10' });
  let refreshes = 0; const ctx = { refresh: () => refreshes++ };
  for (const evil of ['"><img src=x onerror=alert(1)>', '2026-13', '26-1', "2026-10' onfocus='x"]) {
    reports.change['cmp-a']({ value: evil }, ctx);
    reports.change['cmp-b']({ value: evil }, ctx);
    assert.ok(!render().includes('<img'), 'no injected tag');
    assert.ok(!/value="[^"]*(onfocus|onerror)/.test(render()), 'no injected attribute');
  }
  reports.change['cmp-a']({ value: '2026-08' }, ctx);
  assert.ok(render().includes('value="2026-08"'), 'a valid month is accepted');
  // Defense in depth: even if a bad month reached render() some other way, it must be escaped.
  const evilState = { transactions: [], settings: DEFAULTS, month: '"><img src=x onerror=1>' };
  assert.ok(!reports.render(evilState).includes('<img'), 'reports escapes month values');
  assert.ok(!allViews.find((v) => v.id === 'dashboard').render({ ...evilState, transactions: [data[0]] }).includes('<img'), 'month picker escapes');
  assert.equal(refreshes, 9); // 4 bad values x 2 handlers + 1 good value: every input redraws
  assert.equal(models.isValidMonth('2026-10'), true);
  assert.equal(models.isValidMonth('2026-00'), false);
  assert.equal(models.isValidMonth('<x>'), false);
});

await test('FIX 3: blocked/failed database opens recover; other tabs can upgrade', async () => {
  let mode = 'error', opens = 0, closed = 0, lastReq;
  const fakeDb = {
    objectStoreNames: { contains: () => true }, close() { closed++; },
    transaction() { const tx = {}; tx.objectStore = () => ({ getAll() { const r = { result: ['row'] }; queueMicrotask(() => tx.oncomplete()); return r; } }); return tx; },
  };
  globalThis.indexedDB = { open() {
    opens++; const req = (lastReq = {});
    queueMicrotask(() => {
      if (mode === 'error') { req.error = new Error('boom'); req.onerror(); }
      else if (mode === 'blocked') req.onblocked();
      else { req.result = fakeDb; req.onsuccess(); }
    });
    return req;
  } };
  const db = await import('../js/db.js');
  await assert.rejects(db.getAll('transactions'), /boom/);                                  // 1st: fails...
  mode = 'blocked';
  await assert.rejects(db.getAll('transactions'), (e) => e.name === 'DatabaseBlockedError'); // ...2nd: blocked
  lastReq.result = fakeDb; lastReq.onsuccess();                                              // late success after giving up
  assert.equal(closed, 1, 'late connection is closed, not leaked');
  mode = 'ok';
  assert.deepEqual(await db.getAll('transactions'), ['row']);                                // 3rd: recovers (no stuck failure)
  assert.equal(opens, 3);
  let told = 0; db.onDatabaseOutdated(() => told++);
  fakeDb.onversionchange();                                                                  // another tab upgrades
  assert.equal(closed, 2); assert.equal(told, 1);
  await db.getAll('transactions'); assert.equal(opens, 4, 'reopens after being closed');
  fakeDb.onversionchange(); // drop the cached connection so later tests can plug in their own fake database
});

await test('FIX 4: createdAt must be a finite positive number', () => {
  for (const bad of [Infinity, -Infinity, NaN, -5, 0, 'abc', null, undefined, {}]) {
    const t = buildTransaction({ type: 'expense', amount: 5, date: '2026-10-01', createdAt: bad }).value;
    assert.ok(Number.isFinite(t.createdAt) && t.createdAt > 0, `createdAt ${String(bad)} was cleaned`);
  }
  assert.equal(buildTransaction({ type: 'expense', amount: 5, date: '2026-10-01', createdAt: 1700000000000 }).value.createdAt, 1700000000000);
  const r = parseBackup('{"app":"spending-tracker","version":1,"transactions":[{"type":"expense","amount":5,"date":"2026-10-01","createdAt":1e999}]}');
  assert.ok(Number.isFinite(r.transactions[0].createdAt));   // the real attack: 1e999 inside a JSON file
});

await test('FIX 5a: no shadowed alert(); handler tables are Maps', () => {
  const fs = require_fs();
  assert.ok(!/^\s*(const|let|var|function)\s+alert\b/m.test(fs.readFileSync(new URL('../js/views/dashboard.js', import.meta.url), 'utf8')));
  const table = collectHandlers([{ id: 'x', click: { a() {} } }], 'click', { b() {} });
  assert.ok(table instanceof Map && table.has('a') && table.has('b'));
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal(table.get(name), undefined, name);
  const warned = []; const orig = console.warn; console.warn = (m) => warned.push(m);
  collectHandlers([{ id: 'one', click: { same() {} } }, { id: 'two', click: { same() {} } }], 'click');
  console.warn = orig;
  assert.equal(warned.length, 1, 'duplicate handler names are reported');
  for (const v of allViews) for (const kind of ['click', 'change', 'submit', 'input']) collectHandlers([v], kind);
  collectHandlers(allViews, 'click'); collectHandlers(allViews, 'change'); collectHandlers(allViews, 'submit'); // real views: no duplicates (a warning would be printed above)
});

await test('FIX 5b: Replace import resets budget + goal, Merge keeps them', () => {
  const file = { currency: '$' };                       // backup that has NO budget/goal
  const replace = models.settingsForImport(file, 'replace');
  assert.deepEqual(replace.budget, DEFAULTS.budget); assert.deepEqual(replace.goal, DEFAULTS.goal);
  assert.deepEqual(replace.customCategories, []); assert.deepEqual(replace.recurring, []);
  assert.equal(replace.currency, '$');
  replace.budget.dailyLimit = 999; assert.equal(DEFAULTS.budget.dailyLimit, 0, 'defaults are copied, not shared');
  const merge = models.settingsForImport(file, 'merge');
  assert.equal('budget' in merge, false); assert.equal('goal' in merge, false);
  const withBudget = models.settingsForImport({ budget: { dailyLimit: 50, categoryLimits: {} } }, 'replace');
  assert.equal(withBudget.budget.dailyLimit, 50);       // the file's own budget wins
  assert.equal(models.settingsForImport({}, 'replace').lastBackup, undefined); // never touches the backup time
});

await test('FIX 5c: CSP header exists and the app obeys it', () => {
  const fs = require_fs();
  const cfg = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const csp = cfg.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
  const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src'));
  assert.ok(scriptSrc && !/unsafe-inline|unsafe-eval|\*/.test(scriptSrc), 'scripts: same-origin only');
  assert.ok(csp.includes("object-src 'none'") && csp.includes("frame-ancestors 'none'"));
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'index.html has no inline <script>');
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'index.html has no inline onclick-style attributes');
  assert.ok(!/<link[^>]+href="https?:/i.test(html) && !/<script[^>]+src="https?:/i.test(html), 'no external files');
  const jsFiles = fs.readdirSync(new URL('../js/', import.meta.url), { recursive: true }).filter((f) => f.endsWith('.js'));
  for (const f of jsFiles) {
    const src = fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    assert.ok(!/\beval\s*\(|new\s+Function\s*\(|\son(click|change|submit|error|load)\s*=\s*["'\\]/.test(src), `${f} uses eval / inline handlers`);
  }
});

/* ---------- Accessibility + wiring guards ---------- */
await test('CSS contrast: every text/background pair meets WCAG AA (4.5:1) in BOTH themes', () => {
  const fs = require_fs();
  const css = fs.readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // All "--name: #hex" variables declared directly inside blocks with this exact selector.
  const vars = (selector) => Object.fromEntries([...css.matchAll(new RegExp(esc(selector) + '\\s*\\{([^}]*)\\}', 'g'))]
    .flatMap((m) => [...m[1].matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((v) => [v[1], v[2]])));
  const dark = vars(':root');
  const light = { ...dark, ...vars('html[data-theme="light"]') };

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const blend = (fg, bg, a) => '#' + rgb(fg).map((v, i) => Math.round(v * a + rgb(bg)[i] * (1 - a)).toString(16).padStart(2, '0')).join('');

  const failures = [];
  const check = (theme, v, name, fg, bg, min = 4.5) => {
    const f = fg.startsWith('#') ? fg : v[fg], b = bg.startsWith('#') ? bg : v[bg];
    assert.ok(f && b, `${theme}: unknown color in pair "${name}"`);
    const r = ratio(f, b);
    if (r < min) failures.push(`${theme}: ${name} = ${r.toFixed(2)}:1 (${f} on ${b}, needs ${min})`);
  };
  for (const [theme, v] of [['dark', dark], ['light', light]]) {
    for (const [name, fg, bg] of [
      ['text on page', 'text', 'bg'], ['text on card', 'text', 'surface'], ['text on input', 'text', 'surface-2'],
      ['muted on page', 'muted', 'bg'], ['muted on card', 'muted', 'surface'], ['muted on input', 'muted', 'surface-2'],
      ['link on page', 'accent-text', 'bg'], ['link on card', 'accent-text', 'surface'], ['active menu item', 'accent-text', 'surface-2'],
      ['primary button', 'on-accent', 'accent'], ['received amounts', 'ok', 'surface'], ['negative numbers', 'over', 'surface'],
      ['red button', '#ffffff', 'danger-bg'], ['toast', 'bg', 'text'],
    ]) check(theme, v, name, fg, bg);
    check(theme, v, 'over-budget alert', 'over', blend(v.over, v.bg, 0.12));
    check(theme, v, 'info alert', 'text', blend(v.goal, v.bg, 0.12));
    check(theme, v, 'warning alert', theme === 'dark' ? 'warn' : 'text', blend(v.warn, v.bg, 0.14));
  }
  // The big glowing numbers are colored text on the card, in BOTH themes.
  for (const [theme, v] of [['dark', dark], ['light', light]]) {
    for (const c of ['c-income', 'c-expense', 'c-balance', 'c-projected']) check(theme, v, `${c} number on card`, c, 'surface');
    check(theme, v, 'gold/green shine text on card', 'accent-text', 'surface');
    check(theme, v, 'warning bar label', 'text', 'surface-2');
  }
  assert.deepEqual(failures, [], '\n' + failures.join('\n'));
});

await test('every data-click/change/submit in the HTML has a handler (and no handler is dead)', async () => {
  const fs = require_fs();
  const { globalClick, globalChange } = await import('../js/globalActions.js');
  const maps = { click: collectHandlers(allViews, 'click', globalClick), change: collectHandlers(allViews, 'change', globalChange), submit: collectHandlers(allViews, 'submit'), input: collectHandlers(allViews, 'input') };
  const used = { click: new Set(), change: new Set(), submit: new Set(), input: new Set() };
  const scan = (html) => { for (const [, kind, name] of html.matchAll(/data-(click|change|submit|input)="([^"]+)"/g)) used[kind].add(name); };
  scan(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
  const over = { ...DEFAULTS, budget: { dailyLimit: 10, categoryLimits: { food: 5 } }, goal: { label: 'g', amount: 100 },
    customCategories: [{ id: 'c_pets1234', label: 'Pets', kind: 'expense', color: '#2ECC71' }],
    recurring: [{ id: 'r1', name: 'Rent', amount: 5000, kind: 'bill', frequency: 'monthly', category: 'bills', start: '2026-10-05', nextDue: '2026-10-05', createdAt: 1 }] };
  for (const transactions of [[], data]) for (const v of allViews) {
    scan(v.render({ transactions, settings: over, month: '2026-10' }));
    if (v.id === 'bills') { // the form looks different while editing an item (it gets a Cancel button)
      v.click['edit-bill']({ dataset: { id: 'r1' } }, { refresh() {} });
      scan(v.render({ transactions, settings: over, month: '2026-10' }));
      v.click['cancel-bill']({}, { refresh() {} });
    }
  }
  for (const kind of ['click', 'change', 'submit', 'input']) {
    for (const name of used[kind]) assert.ok(maps[kind].has(name), `HTML uses data-${kind}="${name}" but no handler is registered`);
    for (const name of maps[kind].keys()) assert.ok(used[kind].has(name), `handler "${name}" (${kind}) is never used in any HTML`);
  }
});

/* ---------- Android app (Capacitor) guards ---------- */
await test('native shell: platform detection and the share-sheet export path', async () => {
  const { isNative, plugin } = await import('../js/platform.js');
  const { exportJSON, exportCSV, exportExcel } = await import('../js/exporter.js');
  assert.equal(isNative(), false, 'a normal browser/Node is not native');
  assert.equal(plugin('Share'), undefined);

  const written = [], shared = [];
  let cancel = false;
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: {
    Filesystem: { writeFile: async (o) => { written.push(o); return { uri: 'file:///cache/' + o.path }; } },
    Share: { share: async (o) => { shared.push(o); if (cancel) throw new Error('Share canceled'); } } } };
  try {
    assert.equal(isNative(), true);
    const state = { settings: { currency: '₱', budget: {}, goal: {} }, transactions: [data[0]] };
    assert.deepEqual(await exportJSON(state), { ok: true });
    assert.equal(JSON.parse(Buffer.from(written[0].data, 'base64').toString()).transactions.length, 1);
    assert.equal(written[0].directory, 'CACHE');
    assert.equal(shared[0].url, 'file:///cache/' + written[0].path);

    await exportCSV([data[0]]); await exportExcel([data[0]]);
    assert.ok(written[1].path.endsWith('.csv') && written[2].path.endsWith('.xlsx'));
    assert.equal(Buffer.from(written[2].data, 'base64').subarray(0, 2).toString(), 'PK');

    cancel = true;                                           // user closes the share sheet
    assert.deepEqual(await exportJSON(state), { ok: true, cancelled: true });
    cancel = false;
    delete globalThis.Capacitor.Plugins.Share;               // plugin missing in a build
    await assert.rejects(exportJSON(state), /not available/);
  } finally { delete globalThis.Capacitor; }
  assert.equal(isNative(), false);
});

await test('Capacitor config + build script are consistent', async () => {
  const fs = require_fs();
  const cfg = JSON.parse(fs.readFileSync(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
  assert.equal(cfg.webDir, 'www');
  assert.match(cfg.appId, /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/, 'appId must look like com.example.app');
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const name of ['@capacitor/core', '@capacitor/android', '@capacitor/filesystem', '@capacitor/share', '@capacitor/app']) assert.ok(pkg.dependencies[name], name + ' is listed');
  assert.ok(pkg.devDependencies['@capacitor/cli']);
  const script = fs.readFileSync(new URL('../scripts/build-web.mjs', import.meta.url), 'utf8');
  for (const f of ['index.html', 'manifest.webmanifest', 'css', 'js', 'icons']) assert.ok(script.includes(`'${f}'`), f + ' is copied into www/');
  assert.ok(fs.existsSync(new URL('../native/android-res/values/ic_launcher_background.xml', import.meta.url)));
  for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) for (const f of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground']) {
    assert.ok(fs.existsSync(new URL(`../native/android-res/mipmap-${d}/${f}.png`, import.meta.url)), `${d}/${f}.png`);
  }
});

/* ---------- Pitalaan 2.0: periods, daily budget, custom categories, recurring bills ---------- */
await test('periods: day / week / month / year ranges, shifting and typed dates', () => {
  assert.deepEqual(calc.periodRange('week', '2026-12-09'), { from: '2026-12-07', to: '2026-12-13', days: 7 });
  assert.deepEqual(calc.periodRange('month', '2028-02-10'), { from: '2028-02-01', to: '2028-02-29', days: 29 });
  assert.equal(calc.periodRange('year', '2026-05-05').days, 365);
  assert.equal(calc.periodRange('day', '2026-05-05').days, 1);
  assert.equal(calc.shiftPeriod('month', '2026-03-31', -1), '2026-02-28');
  assert.equal(calc.shiftPeriod('week', '2026-01-01', -1), '2025-12-25');
  assert.equal(calc.shiftPeriod('year', '2028-02-29', 1), '2029-02-28');
  assert.equal(calc.anchorFromInput('date', '2026-02-30', '2026-01-01'), null);
  assert.equal(calc.anchorFromInput('month', '2026-13', '2026-01-01'), null);
  assert.equal(calc.anchorFromInput('month', '2026-02', '2026-03-31'), '2026-02-28');
  assert.equal(calc.anchorFromInput('year', '2030', '2026-03-31'), '2030-03-31');
  const sums = (p) => calc.totals(calc.inRange(data, ...Object.values(calc.periodRange(p, '2026-10-08')).slice(0, 2)));
  assert.equal(sums('day').expense, 50.2);
  assert.equal(sums('week').expense, 50.2);       // Oct 5-11 holds only the Oct 8 record
  assert.equal(sums('month').expense, 150.3);
  assert.equal(sums('year').income, 1500);
  assert.equal(calc.balanceThrough(data, '2026-10-08'), 1149.7);
  assert.equal(calc.trend(data, 'day', '2026-10-08').length, 0);
  assert.equal(calc.trend(data, 'week', '2026-10-08').length, 7);
  assert.equal(calc.trend(data, 'year', '2026-10-08')[9].expense, 150.3);
  assert.equal(calc.trend(data, 'month', '2026-10-08')[0].label, '1–4');
});

await test('daily budget: converts to week / month / year; old monthly backups migrate', () => {
  const e = calc.budgetEquivalents(100, '2026-02-10');
  assert.deepEqual([e.weekly, e.monthly, e.yearly, e.monthDays], [700, 2800, 36500, 28]);
  assert.equal(calc.budgetEquivalents(100, '2028-02-10').yearly, 36600);
  assert.equal(calc.periodBudget(10, 31), 310);
  assert.deepEqual(models.cleanBudget({ dailyLimit: '12.5', categoryLimits: { food: 3, bad: -1, __proto__: 5 } }), { dailyLimit: 12.5, categoryLimits: { food: 3 } });
  const old = models.cleanBudget({ totalLimit: 3650, categoryLimits: { food: 365 } }); // monthly amounts in an old backup
  assert.equal(old.dailyLimit, 120); assert.equal(old.categoryLimits.food, 12);
  assert.deepEqual(models.cleanBudget(models.cleanBudget({ totalLimit: 3650 })), { dailyLimit: 120, categoryLimits: {} }, 'cleaning twice changes nothing');
  assert.deepEqual(models.cleanBudget(null), { dailyLimit: 0, categoryLimits: {} });
  const flags = calc.categoryFlags(data.filter((t) => t.date.startsWith('2026-10')), { food: 5 }, undefined, 31);
  assert.equal(flags[0].limit, 155); assert.equal(flags[0].state, 'ok');
});

await test('custom categories: validated, unique, used everywhere', async () => {
  const { expenseCategories, incomeCategories, findCategory } = await import('../js/config.js');
  const bad = models.cleanCustomCategories([
    { id: 'c_ok123456', label: '  Pets  ', kind: 'expense', color: '#123456' },
    { id: 'c_ok123456', label: 'Dup id', kind: 'expense', color: '#123456' },
    { id: 'food', label: 'Steals built-in id' }, { id: 'c_nolabel1', label: '  ' },
    { id: 'c_evil1234', label: 'Evil', kind: 'income', color: 'red;background:url(x)' }, 'junk', null,
  ]);
  assert.deepEqual(bad.map((c) => [c.id, c.label, c.kind, c.color]), [['c_ok123456', 'Pets', 'expense', '#123456'], ['c_evil1234', 'Evil', 'income', '#94A3B8']]);
  assert.equal(models.cleanCustomCategories(Array.from({ length: 80 }, (_, i) => ({ id: 'c_n' + String(i).padStart(4, '0'), label: 'x' + i }))).length, 30);
  const mine = [{ id: 'c_pets1234', label: 'Pets', kind: 'expense', color: '#2ECC71' }];
  const list = expenseCategories(mine);
  assert.equal(list.at(-1).id, 'other'); assert.equal(list.at(-2).id, 'c_pets1234');
  assert.equal(incomeCategories(mine).some((c) => c.id === 'c_pets1234'), false);
  assert.equal(findCategory('c_pets1234', mine).label, 'Pets'); assert.equal(findCategory('c_pets1234'), undefined);
  assert.equal(models.buildCategory({ label: 'pets' }, mine).ok, false, 'duplicate name (any case)');
  assert.equal(models.buildCategory({ label: 'Food' }, []).ok, false, 'clashes with a built-in');
  assert.equal(models.buildCategory({ label: '   ' }, []).ok, false);
  assert.equal(models.buildCategory({ label: 'Food', kind: 'income' }, []).ok, true, 'same name is fine for the other type');
  const t = { ...tx('expense', 80, '2026-10-03'), category: 'c_pets1234' };
  assert.equal(calc.spentByCategory([t], list)[0].label, 'Pets');
  assert.equal(calc.spentByCategory([t]).length, 0);
  const backup = JSON.stringify({ app: 'spending-tracker', version: 1, settings: { customCategories: mine }, transactions: [t] });
  assert.equal(parseBackup(backup).transactions[0].category, 'c_pets1234', 'backup keeps custom categories');
  assert.equal(parseBackup(JSON.stringify({ app: 'spending-tracker', version: 1, transactions: [t] })).transactions[0].category, 'other');
  assert.equal(parseBackup(JSON.stringify({ app: 'spending-tracker', version: 1, transactions: [t] }), mine).transactions[0].category, 'c_pets1234', 'merge knows existing categories');
});

await test('recurring: validation, schedule math, due states, totals', () => {
  const ok = (o, ex, ids) => models.buildRecurring({ name: 'Netflix', amount: 399, kind: 'subscription', frequency: 'monthly', category: 'bills', nextDue: '2026-10-05', ...o }, ex, ids);
  assert.equal(ok({ name: '  ' }).ok, false); assert.equal(ok({ amount: 0 }).ok, false); assert.equal(ok({ frequency: 'daily' }).ok, false);
  assert.equal(ok({ nextDue: '2026-02-30' }).ok, false);
  assert.equal(ok({ kind: 'x' }).value.kind, 'bill');
  assert.equal(ok({ category: 'nope' }, null, ['bills', 'food']).value.category, 'bills');
  assert.equal(ok({ name: 'x'.repeat(99) }).value.name.length, 40);
  const first = ok({}).value;
  assert.equal(first.start, '2026-10-05');
  assert.equal(ok({ nextDue: '2026-11-05' }, first).value.start, '2026-11-05', 'moving the date re-anchors');
  assert.equal(ok({ amount: 500 }, first).value.start, '2026-10-05', 'other edits keep the anchor');
  assert.equal(models.cleanRecurring([first, first, { bad: 1 }, null]).length, 1, 'dupes and junk dropped');
  // schedules: a monthly bill on the 31st stays on the 31st when the month allows it
  assert.equal(calc.nextAfter('2026-01-31', 'monthly', '2026-01-31'), '2026-02-28');
  assert.equal(calc.nextAfter('2026-01-31', 'monthly', '2026-02-28'), '2026-03-31');
  assert.equal(calc.nextAfter('2026-10-05', 'weekly', '2026-10-05'), '2026-10-12');
  assert.equal(calc.nextAfter('2026-10-05', 'yearly', '2026-10-05'), '2027-10-05');
  assert.equal(calc.nextAfter('2026-10-05', 'monthly', '2020-01-01'), '2026-10-05', 'before the start: the start itself');
  assert.equal(calc.nextAfter('2024-02-29', 'yearly', '2024-02-29'), '2025-02-28');
  assert.equal(calc.nextAfter('1990-01-01', 'weekly', '2026-12-09'), '2026-12-14');
  assert.equal(calc.dueState('2026-12-01', '2026-12-09').state, 'overdue');
  assert.equal(calc.dueState('2026-12-09', '2026-12-09').state, 'today');
  assert.equal(calc.dueState('2026-12-16', '2026-12-09').state, 'soon');
  assert.equal(calc.dueState('2026-12-17', '2026-12-09').state, 'later');
  const list = [{ ...first, amount: 100, frequency: 'weekly' }, { ...first, amount: 1200, frequency: 'yearly' }, { ...first, amount: 50 }];
  // weekly 100 -> 5200/yr, yearly 1200 -> 1200/yr, monthly 50 -> 600/yr  = 7000/yr = 583.33/mo
  assert.deepEqual(calc.recurringTotals(list), { perMonth: 583.33, perYear: 7000 });
});

await test('store: custom categories + bills work end to end (fake database)', async () => {
  const rows = { transactions: new Map(), settings: new Map() };
  globalThis.indexedDB = { open() {
    const req = {};
    queueMicrotask(() => {
      req.result = {
        objectStoreNames: { contains: () => true }, close() {},
        transaction(name) {
          const tx = {}; const m = rows[name];
          tx.objectStore = () => ({
            getAll() { const r = { result: [...m.values()] }; queueMicrotask(() => tx.oncomplete()); return r; },
            put(v) { m.set(v.id ?? v.key, v); queueMicrotask(() => tx.oncomplete()); return { result: undefined }; },
            delete(k) { m.delete(k); queueMicrotask(() => tx.oncomplete()); return {}; },
            clear() { m.clear(); queueMicrotask(() => tx.oncomplete()); return {}; },
          });
          return tx;
        },
      };
      req.onsuccess();
    });
    return req;
  } };
  // (db.js caches its connection from the earlier test, so import a fresh copy of store + db)
  const st = await import('../js/store.js?fresh=1');
  await st.loadAll();
  const added = await st.addCategory({ label: 'Pets', kind: 'expense', color: '#2ECC71' });
  assert.equal(added.ok, true);
  assert.equal((await st.addCategory({ label: 'pets' })).ok, false);
  const id = added.value.id;
  await st.saveTransaction({ type: 'expense', amount: 40, category: id, date: '2026-10-02' });
  assert.equal(st.getState().transactions[0].category, id);
  await st.saveSetting('budget', { dailyLimit: 10, categoryLimits: { [id]: 4 } });
  assert.equal(st.getState().settings.budget.categoryLimits[id], 4);

  const saved = await st.saveRecurring({ name: 'Rent', amount: 5000, kind: 'bill', frequency: 'monthly', category: id, nextDue: '2026-10-05' });
  assert.equal(saved.ok, true);
  const bill = st.getState().settings.recurring[0];
  const paid = await st.payRecurring(bill.id);
  assert.equal(paid.ok, true);
  assert.equal(st.getState().settings.recurring[0].nextDue, '2026-11-05', 'due date moved forward');
  const logged = st.getState().transactions.find((t) => t.note === 'Rent');
  assert.ok(logged && logged.amount === 5000 && logged.type === 'expense', 'payment became a record');

  await st.removeCategory(id);                                   // everything that used it is tidied
  const s = st.getState();
  assert.equal(s.settings.customCategories.length, 0);
  assert.ok(s.transactions.every((t) => t.category !== id));
  assert.equal(s.transactions.find((t) => t.note === 'Rent').category, 'other');
  assert.equal(s.settings.budget.categoryLimits[id], undefined);
  assert.equal(s.settings.recurring[0].category, 'bills');

  st.setPeriod('week'); st.setDay('2026-10-08');
  assert.deepEqual([s.period, s.day, s.month], ['week', '2026-10-08', '2026-10']);
  st.setDay('2026-02-30'); assert.equal(s.day, '2026-10-08', 'invalid dates are ignored');
  st.shiftPeriod(1); assert.equal(s.day, '2026-10-15');
  st.setPeriod('decade'); assert.equal(s.period, 'week');
  assert.equal(st.setFromInput('2026-10-20'), true); assert.equal(st.setFromInput('nope'), false);
  assert.equal((await st.deleteRecurring(bill.id), st.getState().settings.recurring.length), 0);
});

console.log(`\n${n} test groups passed`);

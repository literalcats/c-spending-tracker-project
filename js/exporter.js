/* =====================================================================
   exporter.js — getting data OUT of the app and (JSON only) back IN.
     - JSON  : export + import (full backup)
     - CSV   : export only
     - Excel : export only (.xlsx)
   ===================================================================== */
import { APP_FILE_TAG, FILE_VERSION, CURRENCIES, findCategory } from './config.js';
import { buildTransaction, cleanBudget, cleanCustomCategories, cleanGoal, cleanRecurring } from './models.js';
import { buildXlsx } from './xlsx.js';
import { isNative, plugin } from './platform.js';

// ---- Download helper: turns data into a file the user can keep ----
// In a browser it saves the file. Inside the Android app it writes the file and
// opens the phone's share sheet (Save to Drive, send by email, and so on).
// Returns { ok: true } or { ok: true, cancelled: true } if the user closed the share sheet.
async function download(filename, blob) {
  if (isNative()) return shareNative(filename, blob);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true };
}

// Blob -> base64 text (the Filesystem plugin writes files from base64).
async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function shareNative(filename, blob) {
  const Filesystem = plugin('Filesystem'), Share = plugin('Share');
  if (!Filesystem || !Share) throw new Error('File sharing is not available in this app build.');
  const { uri } = await Filesystem.writeFile({ path: filename, data: await toBase64(blob), directory: 'CACHE' });
  try {
    await Share.share({ title: filename, dialogTitle: 'Save or send your file', url: uri });
    return { ok: true };
  } catch (err) {
    if (/cancel/i.test(String(err?.message))) return { ok: true, cancelled: true }; // user closed the sheet
    throw err;
  }
}
const stamp = () => new Date().toISOString().slice(0, 10);

// ---- JSON: export ----
export function exportJSON(state) {
  const backup = {
    app: APP_FILE_TAG, version: FILE_VERSION, exportedAt: new Date().toISOString(),
    settings: {
      currency: state.settings.currency, budget: state.settings.budget, goal: state.settings.goal,
      customCategories: state.settings.customCategories ?? [], recurring: state.settings.recurring ?? [],
    },
    transactions: state.transactions,
  };
  return download(`pitalaan-backup-${stamp()}.json`, new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
}

// ---- JSON: read + CHECK a file's text. Never trusts the file. ----
// `knownCustom` = categories the user already has, so merging a backup keeps records in them.
export function parseBackup(text, knownCustom = []) {
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, error: 'That file is not valid JSON.' }; }
  if (!data || data.app !== APP_FILE_TAG || !Array.isArray(data.transactions)) {
    return { ok: false, error: 'This is not a Pitalaan (Spending Tracker) backup file.' };
  }
  if (Number(data.version) > FILE_VERSION) {
    return { ok: false, error: 'This backup is from a newer version of the app.' };
  }
  const s = data.settings || {};
  const fileCustom = cleanCustomCategories(s.customCategories);
  const custom = [...knownCustom, ...fileCustom.filter((c) => !knownCustom.some((k) => k.id === c.id))];
  const transactions = [];
  let skipped = 0;
  for (const raw of data.transactions) {
    const r = buildTransaction(raw || {}, null, custom);
    r.ok ? transactions.push(r.value) : skipped++; // bad rows are skipped, not fatal
  }
  const settings = {};
  if (Array.isArray(s.customCategories)) settings.customCategories = fileCustom;
  if (Array.isArray(s.recurring)) settings.recurring = cleanRecurring(s.recurring);
  if (CURRENCIES.includes(s.currency)) settings.currency = s.currency;
  if (s.budget) settings.budget = cleanBudget(s.budget);
  if (s.goal) settings.goal = cleanGoal(s.goal);
  return { ok: true, transactions, skipped, settings };
}

// ---- Table rows used by both CSV and Excel ----
const labelOf = (t, custom) => findCategory(t.category, custom)?.label || 'Other';
function tableRows(transactions, custom = []) {
  const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date));
  return [
    ['Date', 'Type', 'Category', 'Note', 'Amount'],
    ...sorted.map((t) => [t.date, t.type === 'income' ? 'Received' : 'Spent', labelOf(t, custom), t.note, t.amount]),
  ];
}

// ---- CSV: export ----
function csvCell(v) {
  let s = String(v);
  if (/^[=+@-]/.test(s) && typeof v === 'string') s = "'" + s; // stops "formula injection" in Excel
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function exportCSV(transactions, custom = []) {
  const text = tableRows(transactions, custom).map((r) => r.map(csvCell).join(',')).join('\r\n');
  // \uFEFF (BOM) makes Excel read special characters correctly.
  return download(`pitalaan-${stamp()}.csv`, new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }));
}

// ---- Excel: export ----
export function exportExcel(transactions, custom = []) {
  return download(`pitalaan-${stamp()}.xlsx`, buildXlsx(tableRows(transactions, custom)));
}

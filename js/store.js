/* =====================================================================
   store.js — the app's single "source of truth" (the current data).
   HOW IT WORKS:
     1. loadAll() reads the database into `state` once at startup.
     2. Any change (add/edit/delete...) → save to IndexedDB → update
        `state` → call every subscriber so the screen re-draws.
   Views never touch the database directly; they only call these functions.
   ===================================================================== */
import * as db from './db.js';
import { DEFAULT_SETTINGS, CURRENCIES } from './config.js';
import { buildTransaction, buildCategory, buildRecurring, cleanBudget, cleanCustomCategories, cleanGoal, cleanRecurring, cleanTimestamp, isValidDate, settingsForImport, todayStr } from './models.js';
import { expenseCategories } from './config.js';
import { nextAfter, shiftPeriod as movePeriod, anchorFromInput } from './calc.js';

const state = {
  transactions: [],
  settings: structuredClone(DEFAULT_SETTINGS),
  period: 'month',               // what the user is summarizing: 'day' | 'week' | 'month' | 'year'
  day: todayStr(),               // a date inside the period being looked at (the "anchor")
  month: todayStr().slice(0, 7), // the month of that date (kept in step with `day`)
};

// ---- Subscribers (a tiny "tell me when data changes" system) ----
const listeners = new Set();
export const getState = () => state;
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() {
  // try/catch: if one listener crashes, the others still run.
  listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } });
}

// ---- Setting cleaners: one per setting key. A Map, so unknown keys are never found. ----
const SETTING_CLEANERS = new Map([
  ['theme', (v) => (v === 'light' ? 'light' : 'dark')],
  ['currency', (v) => (CURRENCIES.includes(v) ? v : DEFAULT_SETTINGS.currency)],
  ['budget', cleanBudget],
  ['goal', cleanGoal],
  ['lastBackup', cleanTimestamp],
  ['customCategories', cleanCustomCategories],
  ['recurring', cleanRecurring],
]);

const sortTx = () =>
  state.transactions.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

// ---- Load everything from IndexedDB (called once at startup) ----
export async function loadAll() {
  const [rows, settingRows] = await Promise.all([db.getAll('transactions'), db.getAll('settings')]);
  state.settings = structuredClone(DEFAULT_SETTINGS);
  for (const { key, value } of settingRows) {
    const clean = SETTING_CLEANERS.get(key);
    if (clean) state.settings[key] = clean(value);
  }
  // Settings first: records may use the user's own categories, which live in settings.
  state.transactions = rows.map((r) => buildTransaction(r, null, state.settings.customCategories)).filter((r) => r.ok).map((r) => r.value);
  sortTx();
  emit();
}

// ---- Transactions ----
// Add a new one, or edit if `id` is given. Returns { ok, error? }.
export async function saveTransaction(input, id = null) {
  const existing = id ? state.transactions.find((t) => t.id === id) : null;
  const result = buildTransaction(input, existing, state.settings.customCategories);
  if (!result.ok) return result;
  await db.put('transactions', result.value);
  state.transactions = state.transactions.filter((t) => t.id !== result.value.id);
  state.transactions.push(result.value);
  sortTx();
  emit();
  return { ok: true };
}

export async function deleteTransaction(id) {
  await db.remove('transactions', id);
  state.transactions = state.transactions.filter((t) => t.id !== id);
  emit();
}

// ---- Settings ----
export async function saveSetting(key, value) {
  const cleaner = SETTING_CLEANERS.get(key);
  if (!cleaner) return;
  const clean = cleaner(value);
  await db.put('settings', { key, value: clean });
  state.settings[key] = clean;
  emit();
}

// ---- What the user is looking at (not saved; resets to "this month" on reload) ----
export function setPeriod(period) {
  if (!['day', 'week', 'month', 'year'].includes(period)) return;
  state.period = period;
  emit();
}
// Jump to any date; `month` follows along.
export function setDay(ds) {
  if (!isValidDate(ds)) return;
  state.day = ds;
  state.month = ds.slice(0, 7);
  emit();
}
export const shiftPeriod = (delta) => setDay(movePeriod(state.period, state.day, delta));
export const goToday = () => setDay(todayStr());
// Typed into the picker (date / month / year box). Returns false if it was not a real value.
export function setFromInput(value) {
  const ds = anchorFromInput(state.period, value, state.day);
  if (!ds) return false;
  setDay(ds);
  return true;
}

// ---- Custom categories ----
export async function addCategory(input) {
  const result = buildCategory(input, state.settings.customCategories);
  if (!result.ok) return result;
  await saveSetting('customCategories', [...state.settings.customCategories, result.value]);
  return { ok: true, value: result.value };
}

// Deleting a category must not orphan anything: its records go to "Other", its limit and any bill using it are tidied.
export async function removeCategory(id) {
  const cat = state.settings.customCategories.find((c) => c.id === id);
  if (!cat) return;
  const fallback = cat.kind === 'income' ? 'income' : 'other';
  const moved = state.transactions.filter((t) => t.category === id).map((t) => ({ ...t, category: fallback }));
  if (moved.length) {
    await db.putMany('transactions', moved);
    const byId = new Map(moved.map((t) => [t.id, t]));
    state.transactions = state.transactions.map((t) => byId.get(t.id) || t);
  }
  const { [id]: _gone, ...limits } = state.settings.budget.categoryLimits;
  await saveSetting('budget', { ...state.settings.budget, categoryLimits: limits });
  await saveSetting('recurring', state.settings.recurring.map((r) => (r.category === id ? { ...r, category: 'bills' } : r)));
  await saveSetting('customCategories', state.settings.customCategories.filter((c) => c.id !== id));
}

// ---- Recurring bills & subscriptions ----
export async function saveRecurring(input, id = null) {
  const existing = id ? state.settings.recurring.find((r) => r.id === id) : null;
  const ids = expenseCategories(state.settings.customCategories).map((c) => c.id);
  const result = buildRecurring(input, existing, ids);
  if (!result.ok) return result;
  await saveSetting('recurring', [...state.settings.recurring.filter((r) => r.id !== result.value.id), result.value]);
  return { ok: true };
}

export const deleteRecurring = (id) => saveSetting('recurring', state.settings.recurring.filter((r) => r.id !== id));

// "Mark paid": write the payment as a normal spending record (dated today), then move the due date forward.
export async function payRecurring(id) {
  const item = state.settings.recurring.find((r) => r.id === id);
  if (!item) return { ok: false, error: 'That bill no longer exists.' };
  const saved = await saveTransaction({ type: 'expense', amount: item.amount, category: item.category, date: todayStr(), note: item.name });
  if (!saved.ok) return saved;
  const nextDue = nextAfter(item.start, item.frequency, item.nextDue);
  await saveSetting('recurring', state.settings.recurring.map((r) => (r.id === id ? { ...r, nextDue } : r)));
  return { ok: true, item, nextDue };
}

// ---- Import: mode 'merge' keeps old data, 'replace' makes the file the whole truth ----
export async function importData({ transactions, settings }, mode) {
  if (mode === 'replace') await db.replaceAll('transactions', transactions); // all-or-nothing
  else await db.putMany('transactions', transactions);

  const incoming = settingsForImport(settings, mode);
  if (mode === 'merge') { // keep what the user already has, and add what the file brings
    const union = (mine, theirs) => [...mine.filter((m) => !theirs.some((t) => t.id === m.id)), ...theirs];
    if (incoming.customCategories) incoming.customCategories = union(state.settings.customCategories, cleanCustomCategories(incoming.customCategories));
    if (incoming.recurring) incoming.recurring = union(state.settings.recurring, cleanRecurring(incoming.recurring));
  }
  const rows = Object.entries(incoming)
    .filter(([key]) => SETTING_CLEANERS.has(key))
    .map(([key, value]) => ({ key, value: SETTING_CLEANERS.get(key)(value) }));
  await db.putMany('settings', rows);
  await loadAll();
}

// ---- Delete everything ----
export async function resetAll() {
  await db.clear('transactions');
  await db.clear('settings');
  await loadAll();
}

/* =====================================================================
   models.js — the SHAPE of our data + validation.
   A "transaction" is one money record: either received or spent.
   Every record (typed by the user OR imported from a file) must pass
   through buildTransaction(). That keeps bad data out of the database.
   ===================================================================== */
import {
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, DEFAULT_SETTINGS, CATEGORY_LABEL_MAX, MAX_CUSTOM_CATEGORIES,
  MAX_RECURRING, FREQUENCIES, BILL_KINDS, expenseCategories, incomeCategories, findCategory,
} from './config.js';

/**
 * One money record, exactly as stored in IndexedDB.
 * @typedef {Object} Transaction
 * @property {string} id         unique id
 * @property {'income'|'expense'} type
 * @property {number} amount     always positive, 2 decimals (the type gives the sign)
 * @property {string} category   an id from config.js
 * @property {string} date       "YYYY-MM-DD"
 * @property {string} note       up to 80 characters
 * @property {number} createdAt  ms timestamp (tie-breaker when sorting)
 */

// Make a unique id for each record.
export function newId() {
  return crypto.randomUUID ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// Today's date as "YYYY-MM-DD" in the user's own timezone.
export function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Get the category list that matches the type (built-in + the user's own `custom` ones).
export function categoriesFor(type, custom = []) {
  return type === 'income' ? incomeCategories(custom) : expenseCategories(custom);
}

// Is this a real calendar date like "2026-02-28"?
export function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// A usable timestamp is a finite number above 0. Anything else (NaN, Infinity, text) becomes 0 = "unknown".
export const cleanTimestamp = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

// Is this a real month like "2026-10"? Use it on EVERY month that comes from an input box.
export const isValidMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s));

/* Which settings get written when a backup is imported?
   "replace" means the file becomes the whole truth, so a budget or goal
   that the file does not contain is reset to its default (not kept). */
export function settingsForImport(settings, mode) {
  const out = { ...settings };
  if (mode === 'replace') {
    for (const key of ['budget', 'goal', 'customCategories', 'recurring']) out[key] ??= structuredClone(DEFAULT_SETTINGS[key]);
  }
  return out;
}

/* Check + clean one transaction.
   Returns { ok: true, value } or { ok: false, error: 'message' }.
   `existing` (optional) keeps the old id/createdAt when editing.
   `custom` = the user's own categories, so their ids are accepted. */
export function buildTransaction(input, existing = null, custom = []) {
  const type = input.type === 'income' ? 'income' : input.type === 'expense' ? 'expense' : null;
  if (!type) return { ok: false, error: 'Choose Spent or Received.' };

  const amount = Math.round(Number(input.amount) * 100) / 100; // 2 decimal places
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Enter an amount above 0.' };
  if (amount > 1e9) return { ok: false, error: 'That amount is too large.' };

  const date = String(input.date || '');
  if (!isValidDate(date)) return { ok: false, error: 'Pick a valid date.' };

  // Unknown category? Fall back to the last one ("Other") instead of failing.
  const list = categoriesFor(type, custom);
  const category = list.some((c) => c.id === input.category) ? input.category : list[list.length - 1].id;

  return {
    ok: true,
    value: {
      id: existing?.id || (typeof input.id === 'string' && input.id) || newId(),
      type, amount, category, date,
      note: String(input.note || '').trim().slice(0, 80),
      createdAt: existing?.createdAt || cleanTimestamp(input.createdAt) || Date.now(),
    },
  };
}

// Clean the budget object (so a bad import can't break the dashboard).
// Limits are stored PER DAY. Older backups stored a MONTHLY total (totalLimit), so those are
// converted once here: monthly x 12 / 365 = per day. Always returns the new shape.
const round4 = (n) => Math.round(n * 10000) / 10000;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function cleanBudget(b) {
  const legacy = !b || typeof b !== 'object' || !Object.hasOwn(b, 'dailyLimit');
  const scale = legacy ? 12 / 365 : 1;
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= 1e9 ? round4(Number(v) * scale) : 0);
  const limits = {};
  const raw = b?.categoryLimits && typeof b.categoryLimits === 'object' ? b.categoryLimits : {};
  for (const [id, value] of Object.entries(raw)) {
    if (BAD_KEYS.has(id) || !/^[a-z0-9_]{1,40}$/i.test(id) || Object.keys(limits).length >= 100) continue;
    const v = num(value);
    if (v) limits[id] = v;
  }
  return { dailyLimit: num(legacy ? b?.totalLimit : b.dailyLimit), categoryLimits: limits };
}

// Clean the savings goal.
export function cleanGoal(g) {
  const amt = Number(g?.amount);
  return {
    label: String(g?.label || '').trim().slice(0, 40),
    amount: Number.isFinite(amt) && amt > 0 ? Math.round(amt * 100) / 100 : 0,
  };
}

/* ---------- Custom categories ---------- */
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const newCategoryId = () => 'c_' + newId().replace(/[^a-z0-9]/gi, '').slice(0, 12);

// Clean the saved list (also used on import, so a bad file can't smuggle in odd ids or colors).
export function cleanCustomCategories(list) {
  if (!Array.isArray(list)) return [];
  const taken = new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].map((c) => c.id));
  const out = [];
  for (const raw of list) {
    if (out.length >= MAX_CUSTOM_CATEGORIES) break;
    const id = typeof raw?.id === 'string' && /^c_[a-z0-9]{4,40}$/i.test(raw.id) ? raw.id : '';
    const label = String(raw?.label ?? '').trim().slice(0, CATEGORY_LABEL_MAX);
    if (!id || !label || taken.has(id)) continue;
    taken.add(id);
    out.push({ id, label, kind: raw.kind === 'income' ? 'income' : 'expense', color: COLOR_RE.test(raw.color) ? raw.color : '#94A3B8' });
  }
  return out;
}

// Check ONE new category typed by the user. Returns { ok, value } or { ok: false, error }.
export function buildCategory(input, custom = []) {
  const label = String(input.label || '').trim().slice(0, CATEGORY_LABEL_MAX);
  if (!label) return { ok: false, error: 'Give the category a name.' };
  if (custom.length >= MAX_CUSTOM_CATEGORIES) return { ok: false, error: `You can have up to ${MAX_CUSTOM_CATEGORIES} custom categories.` };
  const kind = input.kind === 'income' ? 'income' : 'expense';
  const same = categoriesFor(kind, custom).some((c) => c.label.toLowerCase() === label.toLowerCase());
  if (same) return { ok: false, error: 'You already have a category with that name.' };
  const color = COLOR_RE.test(input.color) ? input.color : '#94A3B8';
  return { ok: true, value: { id: newCategoryId(), label, kind, color } };
}

/* ---------- Recurring bills & subscriptions ----------
   One saved item, exactly as stored inside settings.recurring.
   @typedef {Object} Recurring
   @property {string} id
   @property {string} name        up to 40 characters
   @property {number} amount      per payment, always positive
   @property {'bill'|'subscription'} kind
   @property {'weekly'|'monthly'|'yearly'} frequency
   @property {string} category    an expense category id
   @property {string} start       "YYYY-MM-DD" first due date (keeps "the 31st" correct in short months)
   @property {string} nextDue     "YYYY-MM-DD" the next payment date
   @property {number} createdAt
   `validIds` (optional) = category ids this item may use; when given, an unknown one falls back to Bills. */
export function buildRecurring(input, existing = null, validIds = null) {
  const name = String(input.name || '').trim().slice(0, 40);
  if (!name) return { ok: false, error: 'Give it a name.' };

  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Enter an amount above 0.' };
  if (amount > 1e9) return { ok: false, error: 'That amount is too large.' };

  const frequency = FREQUENCIES.some(([v]) => v === input.frequency) ? input.frequency : null;
  if (!frequency) return { ok: false, error: 'Choose how often it repeats.' };
  const kind = BILL_KINDS.some(([v]) => v === input.kind) ? input.kind : 'bill';

  const nextDue = String(input.nextDue || '');
  if (!isValidDate(nextDue)) return { ok: false, error: 'Pick a valid due date.' };

  const wanted = String(input.category || '');
  const okCategory = validIds ? validIds.includes(wanted) : /^[a-z0-9_]{1,40}$/i.test(wanted);
  const category = okCategory ? wanted : 'bills';

  // Keep the original "start" while the due date still follows the schedule; re-anchor if the user moved it.
  const start = existing ? (existing.nextDue === nextDue ? existing.start : nextDue)
    : (isValidDate(String(input.start || '')) ? String(input.start) : nextDue);
  return {
    ok: true,
    value: {
      id: existing?.id || (typeof input.id === 'string' && input.id) || newId(),
      name, amount, kind, frequency, category, start, nextDue,
      createdAt: existing?.createdAt || cleanTimestamp(input.createdAt) || Date.now(),
    },
  };
}

// Clean the saved list (also used on import). Bad rows are dropped, ids stay unique.
export function cleanRecurring(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (out.length >= MAX_RECURRING) break;
    const r = buildRecurring(raw || {});
    if (r.ok && !seen.has(r.value.id)) { seen.add(r.value.id); out.push(r.value); }
  }
  return out;
}

// Name of a category for display; unknown ids (e.g. a deleted custom category) show as "Other".
export const categoryLabel = (id, custom = []) => findCategory(id, custom)?.label || 'Other';

// Which date / period a screen should show. Defensive: a bad value (e.g. from a bug) falls back instead of crashing.
export const anchorOf = (state) =>
  isValidDate(state.day) ? state.day : isValidMonth(state.month) ? `${state.month}-01` : todayStr();
export const periodOf = (state) => (['day', 'week', 'month', 'year'].includes(state.period) ? state.period : 'month');

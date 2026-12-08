/* =====================================================================
   config.js — ALL the app's settings and fixed lists live here.
   WHY: if you want a new category or a new currency, you only edit THIS
   file. Nothing else in the program needs to change.
   (Pitalaan = Pitaka (wallet) + Talaan (record/ledger).)
   ===================================================================== */

// ---- Database info (used by db.js) ----
export const DB_NAME = 'spending-tracker';      // (kept from before the rename to Pitalaan, so nobody loses their data)
export const DB_VERSION = 1;          // bump this ONLY when you add/remove an object store
export const APP_FILE_TAG = 'spending-tracker'; // written inside exported JSON files (kept so old backups still import)
export const FILE_VERSION = 1;        // version of the JSON export format

// ---- Spending categories (shown in forms, charts, budgets) ----
// color = the chart color for this category
export const EXPENSE_CATEGORIES = [
  { id: 'food',      label: 'Food',      color: '#34A853' },
  { id: 'transport', label: 'Transport', color: '#4285F4' },
  { id: 'school',    label: 'School',    color: '#FBBC05' },
  { id: 'bills',     label: 'Bills',     color: '#EA4335' },
  { id: 'fun',       label: 'Fun',       color: '#E8710A' },
  { id: 'shopping',  label: 'Shopping',  color: '#9C6ADE' },
  { id: 'health',    label: 'Health',    color: '#26A69A' },
  { id: 'other',     label: 'Other',     color: '#9AA0A6' },
];

// ---- Money-received categories (allowance is the main one) ----
export const INCOME_CATEGORIES = [
  { id: 'allowance', label: 'Allowance', color: '#34A853' },
  { id: 'gift',      label: 'Gift',      color: '#FBBC05' },
  { id: 'income',    label: 'Other income', color: '#4285F4' },
];

// ---- Custom categories (made by the user, stored in settings.customCategories) ----
// A custom category looks like { id: 'c_ab12cd34ef56', label, color, kind: 'expense' | 'income' }.
// The built-in lists above always END with the catch-all ("Other"), so custom ones slot in just before it.
export const MAX_CUSTOM_CATEGORIES = 30;
export const CATEGORY_LABEL_MAX = 20;
// Swatches offered when making a category (name is only used as the accessible label).
export const CATEGORY_COLORS = [
  { name: 'Emerald', color: '#2ECC71' }, { name: 'Gold', color: '#F2C94C' }, { name: 'Sky', color: '#4DA3FF' },
  { name: 'Coral', color: '#FF7B72' }, { name: 'Orange', color: '#FF9F43' }, { name: 'Violet', color: '#A78BFA' },
  { name: 'Pink', color: '#F472B6' }, { name: 'Teal', color: '#2DD4BF' }, { name: 'Lime', color: '#A3E635' },
  { name: 'Slate', color: '#94A3B8' }, { name: 'Brown', color: '#C08457' }, { name: 'Mint', color: '#86EFAC' },
];

// The full lists the app should show: built-ins + the user's own, with the catch-all kept last.
const withCustom = (base, custom, kind) =>
  [...base.slice(0, -1), ...custom.filter((c) => c.kind === kind), base[base.length - 1]];
export const expenseCategories = (custom = []) => withCustom(EXPENSE_CATEGORIES, custom, 'expense');
export const incomeCategories = (custom = []) => withCustom(INCOME_CATEGORIES, custom, 'income');

// Find a category (spending OR income) by id. Returns undefined if unknown.
export const findCategory = (id, custom = []) =>
  [...expenseCategories(custom), ...incomeCategories(custom)].find((c) => c.id === id);

// ---- Summary periods (Home, Records and Reports all share one) ----
export const PERIODS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']];

// ---- Recurring bills & subscriptions ----
export const FREQUENCIES = [['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']];
export const BILL_KINDS = [['bill', 'Bill'], ['subscription', 'Subscription']];
export const MAX_RECURRING = 200;
export const DUE_SOON_DAYS = 7; // "due soon" = within this many days

// ---- Currency choices (just the symbol is stored) ----
export const CURRENCIES = ['₱', '$', '€', '£', '¥'];

// ---- Budget rules ----
export const WARN_AT = 0.8; // show a yellow warning when 80% of the budget is used
export const BACKUP_REMIND_DAYS = 14; // nudge the user to export a backup after this many days

// ---- Default values used on a fresh install ----
export const DEFAULT_SETTINGS = {
  theme: 'dark',                              // dark mode is the default
  currency: '₱',
  budget: { dailyLimit: 0, categoryLimits: {} }, // limits are PER DAY; week/month/year are worked out from it. 0 = "no limit set"
  goal: { label: '', amount: 0 },                // savings target (0 = none)
  lastBackup: 0,                                 // time (ms) of the last JSON export; 0 = never
  customCategories: [],                          // the user's own categories (see above)
  recurring: [],                                 // bills & subscriptions (see models.js)
};

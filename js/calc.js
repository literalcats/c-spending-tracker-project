/* =====================================================================
   calc.js — ALL the math. "Pure" functions only:
   they take data IN and give an answer OUT. They never touch the
   screen or the database. That makes them easy to test and impossible
   to break by changing the UI.
   Dates are text like "2026-10-28". Months are text like "2026-10".
   ===================================================================== */
import { EXPENSE_CATEGORIES, WARN_AT, DUE_SOON_DAYS } from './config.js';

const r2 = (n) => Math.round(n * 100) / 100; // round to 2 decimals (avoids 0.1+0.2 problems)

// ---------- Month helpers ----------
export const monthOf = (dateStr) => dateStr.slice(0, 7);
export const inMonth = (txs, ym) => txs.filter((t) => monthOf(t.date) === ym);

export function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// ---------- Totals ----------
// Add up received / spent / net for a list of transactions.
export function totals(txs) {
  let income = 0, expense = 0;
  for (const t of txs) {
    if (t.type === 'income') income += t.amount;
    else expense += t.amount;
  }
  return { income: r2(income), expense: r2(expense), net: r2(income - expense) };
}

// Money left = everything received minus everything spent, up to the END of month `ym`.
// (Money not spent last month carries over to this month.)
export function balanceUpTo(txs, ym) {
  return totals(txs.filter((t) => monthOf(t.date) <= ym)).net;
}

// ---------- Categories ----------
// Spending per category, biggest first. Each item gets a `share` (0 to 1).
// `cats` = the category list to use (built-in + custom). Defaults to the built-in ones.
export function spentByCategory(txs, cats = EXPENSE_CATEGORIES) {
  const sums = {};
  for (const t of txs) if (t.type === 'expense') sums[t.category] = (sums[t.category] || 0) + t.amount;
  const total = Object.values(sums).reduce((a, b) => a + b, 0);
  return cats
    .filter((c) => sums[c.id] > 0)
    .map((c) => ({ ...c, total: r2(sums[c.id]), share: total ? sums[c.id] / total : 0 }))
    .sort((a, b) => b.total - a.total);
}

// ---------- Weeks ----------
// Weeks run Monday → Sunday. Returns the Monday of the week a date is in.
function weekStart(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

// One entry per week of the month: { label: "5–11", income, expense }
export function byWeek(txs, ym) {
  const last = daysInMonth(ym);
  const weeks = new Map(); // Monday date -> week info
  for (let day = 1; day <= last; day++) {
    const key = weekStart(`${ym}-${String(day).padStart(2, '0')}`);
    if (!weeks.has(key)) weeks.set(key, { from: day, to: day, income: 0, expense: 0 });
    weeks.get(key).to = day;
  }
  for (const t of inMonth(txs, ym)) {
    const w = weeks.get(weekStart(t.date));
    if (w) w[t.type === 'income' ? 'income' : 'expense'] += t.amount;
  }
  return [...weeks.values()].map((w) => ({
    label: w.from === w.to ? `${w.from}` : `${w.from}–${w.to}`,
    income: r2(w.income), expense: r2(w.expense),
  }));
}

// ---------- Budget ----------
// How much of a limit is used? state: none | ok | warn | over
export function budgetStatus(spent, limit) {
  if (!limit) return { state: 'none', ratio: 0, left: null };
  const ratio = spent / limit;
  const state = spent > limit ? 'over' : ratio >= WARN_AT ? 'warn' : 'ok';
  return { state, ratio, left: r2(limit - spent) };
}

// Which categories have their own limit AND are over / close to it?
// Limits are PER DAY, so they are multiplied by the number of `days` in the period being looked at.
export function categoryFlags(txs, limits, cats = EXPENSE_CATEGORIES, days = 1) {
  const spent = Object.fromEntries(spentByCategory(txs, cats).map((c) => [c.id, c.total]));
  return cats
    .filter((c) => limits[c.id])
    .map((c) => {
      const limit = r2(limits[c.id] * days);
      return { ...c, spent: spent[c.id] || 0, limit, ...budgetStatus(spent[c.id] || 0, limit) };
    });
}

// ---------- Savings goal ----------
export function goalProgress(balance, goal) {
  if (!goal.amount) return { set: false };
  return {
    set: true,
    ratio: Math.max(0, balance) / goal.amount,
    left: r2(Math.max(0, goal.amount - balance)),
    reached: balance >= goal.amount,
  };
}

// ---------- Projection ("if I keep spending like this...") ----------
export function projection(txs, ym, today, limit) {
  const thisMonth = monthOf(today);
  if (ym !== thisMonth) return { mode: ym < thisMonth ? 'past' : 'future' };

  const spent = totals(inMonth(txs, ym)).expense;
  const day = Number(today.slice(8, 10));
  const dim = daysInMonth(ym);
  const perDay = spent / day;
  const daysLeft = dim - day;
  return {
    mode: 'now',
    perDay: r2(perDay),
    daysLeft,
    projectedSpend: r2(perDay * dim),
    projectedBalance: r2(balanceUpTo(txs, ym) - perDay * daysLeft),
    overBudget: Boolean(limit) && perDay * dim > limit, // on pace to break the limit?
  };
}

// ---------- Compare two months ----------
export function compareMonths(txs, a, b, cats = EXPENSE_CATEGORIES) {
  const A = inMonth(txs, a), B = inMonth(txs, b);
  const catA = Object.fromEntries(spentByCategory(A, cats).map((c) => [c.id, c.total]));
  const catB = Object.fromEntries(spentByCategory(B, cats).map((c) => [c.id, c.total]));
  return {
    a: totals(A), b: totals(B),
    categories: cats
      .map((c) => ({ ...c, a: catA[c.id] || 0, b: catB[c.id] || 0 }))
      .filter((c) => c.a || c.b)
      .map((c) => ({ ...c, diff: r2(c.b - c.a) })),
  };
}

// ---------- Backup reminder ----------
// Returns null (no reminder) or { days, never }.
// Counts from the last backup; if there never was one, from the oldest record.
export function backupReminder(txs, lastBackup, now, afterDays) {
  if (!txs.length) return null;
  const since = lastBackup || txs.reduce((oldest, t) => Math.min(oldest, t.createdAt), Infinity);
  const days = Math.floor((now - since) / 86400000);
  return days >= afterDays ? { days, never: !lastBackup } : null;
}

/* =====================================================================
   PERIODS: day / week / month / year.  An "anchor" is any date ("YYYY-MM-DD");
   the period is the day, the Monday-to-Sunday week, the month or the year that contains it.
   ===================================================================== */
const pad = (n) => String(n).padStart(2, '0');
const dayNumber = (ds) => Math.floor(Date.parse(ds + 'T00:00:00Z') / 86400000);
const fromDayNumber = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1..12

export const addDays = (ds, n) => fromDayNumber(dayNumber(ds) + n);
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from); // 0 if same day
export const daysInYear = (y) => (dim(y, 2) === 29 ? 366 : 365);

// Move a date by whole months, keeping the day number when possible (Jan 31 + 1 month = Feb 28/29).
export function addMonthsClamped(ds, months) {
  const [y, m, d] = ds.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  return `${String(ny).padStart(4, '0')}-${pad(nm)}-${pad(Math.min(d, dim(ny, nm)))}`;
}

// { from, to, days } of the period that contains `date`.
export function periodRange(period, date) {
  const [y, m] = date.split('-').map(Number);
  let from = date, to = date;
  if (period === 'week') { from = weekStart(date); to = addDays(from, 6); }
  else if (period === 'month') { from = `${date.slice(0, 7)}-01`; to = `${date.slice(0, 7)}-${pad(dim(y, m))}`; }
  else if (period === 'year') { from = `${String(y).padStart(4, '0')}-01-01`; to = `${String(y).padStart(4, '0')}-12-31`; }
  return { from, to, days: daysBetween(from, to) + 1 };
}

// Go to the previous (-1) or next (+1) day / week / month / year.
export function shiftPeriod(period, date, delta) {
  if (period === 'day') return addDays(date, delta);
  if (period === 'week') return addDays(date, 7 * delta);
  return addMonthsClamped(date, (period === 'year' ? 12 : 1) * delta);
}

// Turn what the user typed in the picker into an anchor date (or null if it is not valid).
// `current` is the anchor now, so switching month/year keeps the same day where possible.
export function anchorFromInput(period, value, current) {
  const v = String(value || '');
  if (period === 'month') {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) return null;
    return addMonthsClamped(`${v}-01`, 0).slice(0, 7) + '-' + pad(Math.min(Number(current.slice(8, 10)), dim(Number(v.slice(0, 4)), Number(v.slice(5, 7)))));
  }
  if (period === 'year') {
    if (!/^\d{4}$/.test(v) || Number(v) < 1970) return null;
    const m = Number(current.slice(5, 7));
    return `${v}-${pad(m)}-${pad(Math.min(Number(current.slice(8, 10)), dim(Number(v), m)))}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return fromDayNumber(dayNumber(v)) === v ? v : null; // rejects 2026-02-30
}

export const inRange = (txs, from, to) => txs.filter((t) => t.date >= from && t.date <= to);

// Money left = everything received minus spent, up to the END of the period.
export const balanceThrough = (txs, to) => totals(txs.filter((t) => t.date <= to)).net;

// One row per bar for the trend chart: week -> 7 days, month -> weeks, year -> 12 months. Day has no trend.
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function trend(txs, period, date) {
  if (period === 'month') return byWeek(txs, date.slice(0, 7));
  const rows = [];
  if (period === 'week') {
    const { from } = periodRange('week', date);
    for (let i = 0; i < 7; i++) {
      const day = addDays(from, i);
      const t = totals(txs.filter((x) => x.date === day));
      rows.push({ label: DAY_NAMES[i], income: t.income, expense: t.expense });
    }
  } else if (period === 'year') {
    const y = date.slice(0, 4);
    for (let m = 1; m <= 12; m++) {
      const t = totals(inMonth(txs, `${y}-${pad(m)}`));
      rows.push({ label: MONTH_NAMES[m - 1], income: t.income, expense: t.expense });
    }
  }
  return rows;
}

// ---------- Daily budget -> other periods ----------
// The budget is set PER DAY. These are the same budget worked out for a week, the month and the year of `date`.
export function budgetEquivalents(daily, date) {
  const [y, m] = date.split('-').map(Number);
  return {
    daily: r2(daily), weekly: r2(daily * 7),
    monthly: r2(daily * dim(y, m)), monthDays: dim(y, m),
    yearly: r2(daily * daysInYear(y)), yearDays: daysInYear(y),
  };
}
export const periodBudget = (daily, days) => r2((Number(daily) || 0) * days);

/* =====================================================================
   RECURRING bills & subscriptions
   ===================================================================== */
// The i-th payment date (0 = the first) of a schedule that starts on `start`.
export function occurrence(start, frequency, i) {
  if (frequency === 'weekly') return addDays(start, 7 * i);
  return addMonthsClamped(start, (frequency === 'yearly' ? 12 : 1) * i);
}

// The first payment date strictly AFTER `date`.
export function nextAfter(start, frequency, date) {
  let i = 0;
  if (frequency === 'weekly') i = Math.max(0, Math.floor(daysBetween(start, date) / 7));
  else {
    const months = (Number(date.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + (Number(date.slice(5, 7)) - Number(start.slice(5, 7)));
    i = Math.max(0, Math.floor(months / (frequency === 'yearly' ? 12 : 1)));
  }
  while (occurrence(start, frequency, i) <= date) i++;           // step forward to just after `date`
  while (i > 0 && occurrence(start, frequency, i - 1) > date) i--; // ...or back if we overshot
  return occurrence(start, frequency, i);
}

const PER_YEAR = { weekly: 52, monthly: 12, yearly: 1 };
export const yearlyCost = (item) => r2(item.amount * PER_YEAR[item.frequency]);
export const monthlyCost = (item) => r2((item.amount * PER_YEAR[item.frequency]) / 12);

export function recurringTotals(list) {
  return {
    perMonth: r2(list.reduce((n, i) => n + monthlyCost(i), 0)),
    perYear: r2(list.reduce((n, i) => n + yearlyCost(i), 0)),
  };
}

// 'overdue' | 'today' | 'soon' | 'later', plus how many days away (negative = late).
export function dueState(nextDue, today) {
  const days = daysBetween(today, nextDue);
  const state = days < 0 ? 'overdue' : days === 0 ? 'today' : days <= DUE_SOON_DAYS ? 'soon' : 'later';
  return { state, days };
}

// Soonest first.
export const sortByDue = (list) => [...list].sort((a, b) => a.nextDue.localeCompare(b.nextDue) || a.name.localeCompare(b.name));

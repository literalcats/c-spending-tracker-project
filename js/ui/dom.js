/* =====================================================================
   ui/dom.js — small helpers for building HTML safely.
   IMPORTANT: always wrap user-typed text in esc() before putting it in
   HTML. This stops someone (or an imported file) from injecting code.
   ===================================================================== */
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 1234.5 → "₱1,234.50"   (negative → "-₱1,234.50")
export function money(n, currency) {
  const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '-' : ''}${currency}${abs}`;
}

// "2026-10-28" → "Oct 28"
export const fmtDate = (ds) =>
  new Date(ds + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// "2026-10" → "October 2026"
export const fmtMonth = (ym) =>
  new Date(ym + '-01T00:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

// A progress bar. ratio can be above 1 (the bar just stops at 100%).
export function progress(ratio, state = 'ok', label = 'Progress') {
  const pct = Math.min(100, Math.round(ratio * 100));
  return `<div class="bar" role="progressbar" aria-label="${esc(label)}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
    <span class="bar-fill ${state}" style="width:${pct}%"></span></div>`;
}

import { icons } from './icons.js';
import { PERIODS } from '../config.js';
import { periodRange } from '../calc.js';

const long = (ds, opts) => new Date(ds + 'T00:00:00').toLocaleDateString('en-US', opts);

// Plain-English description of the period being looked at.
//   day   -> "Wednesday, December 9, 2026"      week -> "Dec 7 – Dec 13, 2026"
//   month -> "December 2026 (31 days)"          year -> "2026 (365 days)"
export function fmtPeriod(period, date) {
  const r = periodRange(period, date);
  if (period === 'day') return long(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  if (period === 'week') return `${long(r.from, { month: 'short', day: 'numeric' })} – ${long(r.to, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  if (period === 'month') return `${fmtMonth(date.slice(0, 7))} (${r.days} days)`;
  return `${date.slice(0, 4)} (${r.days} days)`;
}

// The Day | Week | Month | Year switch + ◀ [date] ▶ + Today. Used on Home, Records and Reports.
export function periodPicker({ period, day }) {
  const input = period === 'month'
    ? `<input type="month" value="${esc(day.slice(0, 7))}" data-change="set-anchor" aria-label="Choose month">`
    : period === 'year'
      ? `<input type="number" inputmode="numeric" min="1970" max="2999" step="1" value="${esc(day.slice(0, 4))}" data-change="set-anchor" aria-label="Choose year">`
      : `<input type="date" value="${esc(day)}" data-change="set-anchor" aria-label="${period === 'week' ? 'Pick any day in the week' : 'Choose day'}">`;
  return `<div class="period-bar">
    <div class="chips period-chips" role="group" aria-label="Summary period">${PERIODS.map(([v, l]) =>
      `<button class="chip ${v === period ? 'on' : ''}" data-click="set-period" data-value="${v}" aria-pressed="${v === period}">${l}</button>`).join('')}</div>
    <div class="period-nav">
      <button class="icon-btn" data-click="period-prev" aria-label="Previous ${period}">${icons.left}</button>
      ${input}
      <button class="icon-btn" data-click="period-next" aria-label="Next ${period}">${icons.right}</button>
      <button class="btn ghost today-btn" data-click="period-today">Today</button>
    </div>
    <p class="muted period-range">${esc(fmtPeriod(period, day))}</p>
  </div>`;
}

/* =====================================================================
   views/dashboard.js — the Home screen: numbers, alerts, chart.
   Everything here follows the Day / Week / Month / Year picker.
   A "view" is an object with:
     id / label / icon  → how it appears in the menu
     render(state)      → returns the HTML for the screen
     click / change / submit / input → (optional) handlers for data-click etc.
   Reading tip: render() at the bottom only ASSEMBLES small helper
   functions. Each helper draws one card and can be read on its own.
   ===================================================================== */
import {
  backupReminder, balanceThrough, budgetStatus, categoryFlags, dueState, goalProgress, inRange, periodBudget,
  periodRange, projection, sortByDue, spentByCategory, totals, trend,
} from '../calc.js';
import { BACKUP_REMIND_DAYS, expenseCategories } from '../config.js';
import { todayStr, anchorOf, periodOf } from '../models.js';
import { esc, money, progress, periodPicker } from '../ui/dom.js';
import { icons } from '../ui/icons.js';
import { txRow } from '../ui/txRow.js';
import { donut, groupedBars } from '../charts.js';

const WORD = { day: 'day', week: 'week', month: 'month', year: 'year' };
const BUDGET_TITLE = { day: 'Daily budget', week: 'Weekly budget', month: 'Monthly budget', year: 'Yearly budget' };

// ---------- Small card builders (each returns an HTML string) ----------

// One glowing number block. `tone` picks its color in the CSS.
const stat = (tone, label, value, sub = '') =>
  `<div class="stat ${tone}"><span class="stat-label">${esc(label)}</span><strong class="stat-value">${esc(value)}</strong><span class="stat-sub">${esc(sub)}</span></div>`;

const banner = (kind, text, extra = '') => `<div class="alert ${kind}">${esc(text)}${extra}</div>`;

// Shown to first-time users (no records yet).
const emptyState = () => `<section class="empty">
  <h2>Start with your allowance</h2>
  <p>Add the money you received, then record what you spend. Your balance, budget and charts appear here.</p>
  <button class="btn primary" data-click="add-tx">${icons.plus} Add your first record</button>
</section>`;

// Budget warnings: the period's budget first, then any category that is over its own limit.
function alertsHtml({ status, limit, flags, proj, cur, spent, period }) {
  const out = [];
  if (status.state === 'over') out.push(banner('over', `Over budget by ${money(-status.left, cur)}. You spent ${money(spent, cur)} of ${money(limit, cur)}.`));
  else if (status.state === 'warn') out.push(banner('warn', `You used ${Math.round(status.ratio * 100)}% of your budget. ${money(status.left, cur)} left.`));
  else if (proj.overBudget) out.push(banner('warn', `At your current pace you will pass your ${money(limit, cur)} budget this ${WORD[period]}.`));
  for (const f of flags.filter((x) => x.state === 'over')) {
    out.push(banner('over', `${f.label} is over its limit by ${money(-f.left, cur)}.`));
  }
  return out.join('');
}

// Bills that are late or due this week (always based on the real today, not the period being viewed).
function billsAlert(recurring, cur) {
  const today = todayStr();
  const rows = sortByDue(recurring).map((r) => ({ r, d: dueState(r.nextDue, today) }));
  const late = rows.filter((x) => x.d.state === 'overdue');
  const soon = rows.filter((x) => x.d.state === 'today' || x.d.state === 'soon');
  const link = ' <a href="#/bills">View bills</a>';
  const out = [];
  if (late.length) out.push(banner('over', `Overdue: ${late.map((x) => `${x.r.name} (${money(x.r.amount, cur)})`).join(', ')}.`, link));
  if (soon.length) out.push(banner('info', `Due soon: ${soon.map((x) => `${x.r.name} (${money(x.r.amount, cur)})`).join(', ')}.`, link));
  return out.join('');
}

// Gentle nudge to export a backup (browsers can delete local data).
function reminderHtml(reminder) {
  if (!reminder) return '';
  const text = reminder.never
    ? "You haven't saved a backup yet. Your data only lives in this browser."
    : `Your last backup was ${reminder.days} days ago.`;
  return banner('info', text, ' <a href="#/data">Back up now</a>');
}

// The 4 glowing blocks. The 4th is a forecast for the current month, otherwise what was saved.
function statsHtml({ t, balance, proj, cur, period }) {
  const fourth = proj.mode === 'now'
    ? stat('projected', 'Projected money left', money(proj.projectedBalance, cur), `at ${money(proj.perDay, cur)} per day`)
    : stat('projected', `Saved this ${WORD[period]}`, money(t.net, cur), 'received minus spent');
  return `<div class="stats">
    ${stat('income', 'Received', money(t.income, cur), `this ${WORD[period]}`)}
    ${stat('expense', 'Spent', money(t.expense, cur), `this ${WORD[period]}`)}
    ${stat('balance', 'Money left', money(balance, cur), `up to the end of this ${WORD[period]}`)}
    ${fourth}
  </div>`;
}

const budgetCard = ({ status, limit, spent, cur, period, daily, days }) => `<section class="card">
  <h3>${BUDGET_TITLE[period]}</h3>
  ${limit
    ? `${progress(status.ratio, status.state, `${BUDGET_TITLE[period]} used`)}<p class="muted">${esc(money(spent, cur))} of ${esc(money(limit, cur))} used</p>
       <p class="muted">${esc(money(daily, cur))} a day × ${days} ${days === 1 ? 'day' : 'days'}. <a href="#/budget">Change daily budget</a></p>`
    : '<p class="muted">No daily budget yet. <a href="#/budget">Set one</a> to get warnings.</p>'}
</section>`;

const goalCard = ({ goal, settingsGoal, cur }) => `<section class="card">
  <h3>${esc(settingsGoal.label || 'Savings goal')}</h3>
  ${goal.set
    ? `${progress(goal.ratio, goal.reached ? 'ok' : 'goal', 'Savings goal progress')}
       <p class="muted">${goal.reached ? 'Goal reached.' : `${esc(money(goal.left, cur))} to go`} (target ${esc(money(settingsGoal.amount, cur))})</p>`
    : '<p class="muted">No target yet. <a href="#/budget">Set a savings goal</a>.</p>'}
</section>`;

// Bars across the period: week -> days, month -> weeks, year -> months. (A single day has no trend.)
function trendCard(rows, cur, period) {
  if (!rows.length) return '';
  const title = { week: 'Day by day', month: 'Week by week', year: 'Month by month' }[period];
  return `<section class="card">
    <h3>${title}</h3>
    ${groupedBars(rows.map((w) => w.label), [
      { name: 'Received', color: '#46d98b', values: rows.map((w) => w.income) },
      { name: 'Spent', color: '#ff7b72', values: rows.map((w) => w.expense) },
    ], cur)}
  </section>`;
}

const categoriesCard = (cats, cur, period) => `<section class="card">
  <h3>Where your money went</h3>
  ${cats.length
    ? `<div class="donut-row">${donut(cats, cur)}<ul class="legend-list">${cats.map((c) =>
        `<li><i style="background:${esc(c.color)}"></i><span>${esc(c.label)}</span><b>${esc(money(c.total, cur))}</b></li>`).join('')}</ul></div>`
    : `<p class="muted">No spending recorded this ${WORD[period]}.</p>`}
</section>`;

const recentCard = (periodTx, cur, custom, period) => `<section class="card">
  <h3>Recent</h3>
  ${periodTx.length
    ? `<ul class="tx-list">${periodTx.slice(0, 5).map((x) => txRow(x, cur, false, custom)).join('')}</ul><a href="#/transactions">See all records</a>`
    : `<p class="muted">Nothing recorded this ${WORD[period]}.</p>`}
</section>`;

// The next three payments coming up.
function upcomingCard(recurring, cur) {
  if (!recurring.length) return '';
  const today = todayStr();
  const rows = sortByDue(recurring).slice(0, 3).map((r) => {
    const d = dueState(r.nextDue, today);
    const when = d.state === 'overdue' ? `${-d.days} day${d.days === -1 ? '' : 's'} late` : d.state === 'today' ? 'today' : `in ${d.days} day${d.days === 1 ? '' : 's'}`;
    return `<li class="tx"><span class="dot" style="background:var(--accent)"></span><div class="tx-main"><strong>${esc(r.name)}</strong><small>Due ${esc(when)}</small></div><span class="amt expense">${esc(money(r.amount, cur))}</span></li>`;
  }).join('');
  return `<section class="card"><h3>Coming up</h3><ul class="tx-list">${rows}</ul><a href="#/bills">Manage bills &amp; subscriptions</a></section>`;
}

// ---------- The view ----------
export default {
  id: 'dashboard', label: 'Home', icon: 'home',

  render(state) {
    const { transactions, settings } = state;
    const period = periodOf(state);
    const day = anchorOf(state);
    if (!transactions.length) return emptyState();

    // 1) Gather the numbers once...
    const cur = settings.currency, daily = settings.budget.dailyLimit || 0;
    const custom = settings.customCategories || [], recurring = settings.recurring || [];
    const range = periodRange(period, day);
    const periodTx = inRange(transactions, range.from, range.to);
    const t = totals(periodTx);
    const limit = periodBudget(daily, range.days);
    const balance = balanceThrough(transactions, range.to);
    const status = budgetStatus(t.expense, limit);
    // The "if I keep spending like this" forecast only makes sense for the month we are in right now.
    const proj = period === 'month' ? projection(transactions, day.slice(0, 7), todayStr(), limit) : { mode: 'other' };
    const cats = expenseCategories(custom);
    const flags = categoryFlags(periodTx, settings.budget.categoryLimits || {}, cats, range.days);
    const goal = goalProgress(balance, settings.goal);
    const reminder = backupReminder(transactions, settings.lastBackup, Date.now(), BACKUP_REMIND_DAYS);

    // 2) ...then assemble the screen from the small builders above.
    return `
      ${periodPicker({ period, day })}
      ${alertsHtml({ status, limit, flags, proj, cur, spent: t.expense, period })}
      ${billsAlert(recurring, cur)}
      ${reminderHtml(reminder)}
      ${statsHtml({ t, balance, proj, cur, period })}
      <div class="grid-2">
        ${budgetCard({ status, limit, spent: t.expense, cur, period, daily, days: range.days })}
        ${goalCard({ goal, settingsGoal: settings.goal, cur })}
      </div>
      ${trendCard(trend(transactions, period, day), cur, period)}
      ${categoriesCard(spentByCategory(periodTx, cats), cur, period)}
      <div class="grid-2">
        ${recentCard(periodTx, cur, custom, period)}
        ${upcomingCard(recurring, cur)}
      </div>`;
  },
};

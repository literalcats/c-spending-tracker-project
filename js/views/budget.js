/* =====================================================================
   views/budget.js — set the DAILY budget (the app works out the weekly,
   monthly and yearly amounts), per-category daily limits, the savings
   goal, and your own custom categories.
   Values are cleaned by store.saveSetting().
   ===================================================================== */
import { CATEGORY_COLORS, CATEGORY_LABEL_MAX, MAX_CUSTOM_CATEGORIES, expenseCategories } from '../config.js';
import { budgetEquivalents, inRange, periodRange, spentByCategory } from '../calc.js';
import { addCategory, removeCategory, saveSetting } from '../store.js';
import { anchorOf, periodOf } from '../models.js';
import { esc, money } from '../ui/dom.js';
import { icons } from '../ui/icons.js';
import { toast } from '../ui/toast.js';

// Show a saved number inside an input (empty if 0 / not set).
const val = (n) => (n ? n : '');
const eqRows = (daily, date, cur) => {
  const e = budgetEquivalents(daily, date);
  return [['Per day', e.daily], ['Per week (7 days)', e.weekly], [`This month (${e.monthDays} days)`, e.monthly], [`This year (${e.yearDays} days)`, e.yearly]]
    .map(([label, amount]) => `<li><span>${esc(label)}</span><b>${esc(money(amount, cur))}</b></li>`).join('');
};

export default {
  id: 'budget', label: 'Budget', icon: 'target',

  render(state) {
    const { budget, goal, currency: cur } = state.settings;
    const custom = state.settings.customCategories || [];
    const day = anchorOf(state);
    const range = periodRange(periodOf(state), day);
    const spentToday = Object.fromEntries(spentByCategory(inRange(state.transactions, range.from, range.to), expenseCategories(custom)).map((c) => [c.id, c.total]));
    const daily = budget.dailyLimit || 0;

    return `<div class="stack">
    <form class="stack" data-submit="save-budget" novalidate>
      <section class="card">
        <h3>Daily spending budget</h3>
        <p class="muted">Set what you can spend in <b>one day</b>. Pitalaan works out the week, month and year for you. You get a warning at 80% and an alert when you go over. Leave empty for no limit.</p>
        <label class="field">Budget per day (${esc(cur)})
          <input name="daily" type="number" inputmode="decimal" min="0" step="0.01" value="${val(daily)}" placeholder="No limit" data-input="daily-preview">
        </label>
        <ul class="eq-list" id="dailyPreview" aria-live="polite" aria-label="What this daily budget adds up to">${eqRows(daily, day, cur)}</ul>
      </section>

      <section class="card">
        <h3>Daily limits per category</h3>
        <p class="muted">Optional. Each one is also <b>per day</b>.</p>
        <div class="cat-fields">
          ${expenseCategories(custom).map((c) => `<label class="field"><span><i class="dot" style="background:${esc(c.color)}"></i>${esc(c.label)}</span>
            <input name="cat_${esc(c.id)}" type="number" inputmode="decimal" min="0" step="0.01" value="${val(budget.categoryLimits?.[c.id])}" placeholder="No limit">
            <small class="muted">Spent this ${esc(periodOf(state))}: ${esc(money(spentToday[c.id] || 0, cur))}</small></label>`).join('')}
        </div>
      </section>

      <section class="card">
        <h3>Savings goal</h3>
        <label class="field">What are you saving for?
          <input name="goalLabel" maxlength="40" value="${esc(goal.label)}" placeholder="e.g. New headphones">
        </label>
        <label class="field">Target amount (${esc(cur)})
          <input name="goalAmount" type="number" inputmode="decimal" min="0" step="0.01" value="${val(goal.amount)}" placeholder="No target">
        </label>
      </section>

      <button class="btn primary" type="submit">Save budget</button>
    </form>

    <section class="card">
      <h3>Your categories</h3>
      <p class="muted">Add your own on top of the built-in ones (up to ${MAX_CUSTOM_CATEGORIES}). Deleting one moves its records to “Other”.</p>
      ${custom.length
        ? `<ul class="tx-list">${custom.map((c) => `<li class="tx"><span class="dot" style="background:${esc(c.color)}"></span>
            <div class="tx-main"><strong>${esc(c.label)}</strong><small>${c.kind === 'income' ? 'Money received' : 'Spending'}</small></div>
            <button class="icon-btn" data-click="delete-category" data-id="${esc(c.id)}" aria-label="Delete category ${esc(c.label)}">${icons.trash}</button></li>`).join('')}</ul>`
        : '<p class="muted">No custom categories yet.</p>'}
      <form data-submit="add-category" novalidate class="cat-form">
        <label class="field">New category name
          <input name="label" maxlength="${CATEGORY_LABEL_MAX}" placeholder="e.g. Pets, Load, Tuition">
        </label>
        <div class="segmented" role="radiogroup" aria-label="Category type">
          <label><input type="radio" name="kind" value="expense" checked><span>Spending</span></label>
          <label><input type="radio" name="kind" value="income"><span>Received</span></label>
        </div>
        <div class="swatches" role="radiogroup" aria-label="Category color">
          ${CATEGORY_COLORS.map((c, i) => `<label class="swatch"><input type="radio" name="color" value="${c.color}" ${i === 0 ? 'checked' : ''}><i style="background:${c.color}" aria-hidden="true"></i><span class="sr">${esc(c.name)}</span></label>`).join('')}
        </div>
        <p class="form-error" id="catError" role="alert"></p>
        <button class="btn" type="submit">${icons.plus} Add category</button>
      </form>
    </section>
    </div>`;
  },

  submit: {
    'save-budget': async (form) => {
      const f = new FormData(form);
      const categoryLimits = {};
      for (const [key, value] of f.entries()) if (key.startsWith('cat_')) categoryLimits[key.slice(4)] = value;
      await saveSetting('budget', { dailyLimit: f.get('daily'), categoryLimits });
      await saveSetting('goal', { label: f.get('goalLabel'), amount: f.get('goalAmount') });
      toast('Budget saved');
    },
    'add-category': async (form) => {
      const f = new FormData(form);
      const result = await addCategory({ label: f.get('label'), kind: f.get('kind'), color: f.get('color') });
      if (!result.ok) { form.querySelector('#catError').textContent = result.error; return; }
      toast(`Added “${result.value.label}”`);
    },
  },

  click: {
    'delete-category': async (el, ctx) => {
      const c = (ctx.state.settings.customCategories || []).find((x) => x.id === el.dataset.id);
      if (!c || !confirm(`Delete “${c.label}”? Its records will move to Other.`)) return;
      await removeCategory(c.id);
      toast('Category deleted');
    },
  },

  // Live: as the daily amount is typed, the week / month / year amounts update without redrawing the page.
  input: {
    'daily-preview': (el, ctx) => {
      const box = document.getElementById('dailyPreview');
      if (box) box.innerHTML = eqRows(Math.max(0, Number(el.value) || 0), anchorOf(ctx.state), ctx.state.settings.currency);
    },
  },
};

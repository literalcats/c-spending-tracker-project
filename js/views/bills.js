/* =====================================================================
   views/bills.js — recurring bills and subscriptions.
   Add things that repeat (rent, Wi-Fi, Netflix...), see what they cost
   per month / per year, get "due soon" warnings, and tap "Mark paid" to
   log the payment as a normal spending record and move the due date on.
   `filter` and `editingId` are local to this file.
   ===================================================================== */
import { BILL_KINDS, FREQUENCIES, expenseCategories } from '../config.js';
import { dueState, monthlyCost, recurringTotals, sortByDue, yearlyCost } from '../calc.js';
import { categoryLabel, todayStr } from '../models.js';
import { deleteRecurring, payRecurring, saveRecurring } from '../store.js';
import { esc, fmtDate, money } from '../ui/dom.js';
import { icons } from '../ui/icons.js';
import { toast } from '../ui/toast.js';

let filter = 'all';      // 'all' | 'bill' | 'subscription'
let editingId = null;    // id of the item shown in the form, or null for a blank form

const CHIPS = [['all', 'All'], ['bill', 'Bills'], ['subscription', 'Subscriptions']];
const FREQ_WORD = { weekly: 'week', monthly: 'month', yearly: 'year' };
const stat = (tone, label, value, sub = '') =>
  `<div class="stat ${tone}"><span class="stat-label">${esc(label)}</span><strong class="stat-value">${esc(value)}</strong><span class="stat-sub">${esc(sub)}</span></div>`;

function dueText({ state, days }) {
  if (state === 'overdue') return `Overdue by ${-days} day${days === -1 ? '' : 's'}`;
  if (state === 'today') return 'Due today';
  return `Due in ${days} day${days === 1 ? '' : 's'}`;
}

function itemRow(r, cur, custom, today) {
  const d = dueState(r.nextDue, today);
  const cat = expenseCategories(custom).find((c) => c.id === r.category);
  return `<li class="bill ${d.state}">
    <span class="dot" style="background:${esc(cat?.color || '#94A3B8')}"></span>
    <div class="tx-main">
      <strong>${esc(r.name)} <span class="tag">${r.kind === 'subscription' ? 'Subscription' : 'Bill'}</span></strong>
      <small>${esc(categoryLabel(r.category, custom))} · every ${FREQ_WORD[r.frequency]} · next ${esc(fmtDate(r.nextDue))}</small>
      <small class="due ${d.state}">${esc(dueText(d))}</small>
    </div>
    <div class="bill-side">
      <span class="amt expense">${esc(money(r.amount, cur))}</span>
      <small class="muted">${esc(money(monthlyCost(r), cur))}/mo</small>
    </div>
    <span class="tx-actions">
      <button class="btn small primary" data-click="pay-bill" data-id="${esc(r.id)}" aria-label="Mark ${esc(r.name)} as paid">${icons.check} Paid</button>
      <button class="icon-btn" data-click="edit-bill" data-id="${esc(r.id)}" aria-label="Edit ${esc(r.name)}">${icons.edit}</button>
      <button class="icon-btn" data-click="delete-bill" data-id="${esc(r.id)}" aria-label="Delete ${esc(r.name)}">${icons.trash}</button>
    </span>
  </li>`;
}

function formCard(state, item) {
  const cur = state.settings.currency, custom = state.settings.customCategories || [];
  const v = item || { name: '', amount: '', kind: 'bill', frequency: 'monthly', category: 'bills', nextDue: todayStr() };
  return `<section class="card" id="billForm">
    <h3>${item ? 'Edit bill or subscription' : 'Add a bill or subscription'}</h3>
    <form data-submit="save-bill" novalidate>
      <div class="segmented" role="radiogroup" aria-label="Kind">
        ${BILL_KINDS.map(([k, l]) => `<label><input type="radio" name="kind" value="${k}" ${v.kind === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}
      </div>
      <label class="field">Name
        <input name="name" maxlength="40" value="${esc(v.name)}" placeholder="e.g. Netflix, Rent, Wi-Fi" required>
      </label>
      <div class="cat-fields">
        <label class="field">Amount each time (${esc(cur)})
          <input name="amount" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(v.amount)}" placeholder="0.00" required>
        </label>
        <label class="field">Repeats
          <select name="frequency">${FREQUENCIES.map(([k, l]) => `<option value="${k}" ${v.frequency === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        </label>
        <label class="field">Category
          <select name="category">${expenseCategories(custom).map((c) => `<option value="${esc(c.id)}" ${v.category === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
        </label>
        <label class="field">${item ? 'Next due date' : 'First due date'}
          <input name="nextDue" type="date" value="${esc(v.nextDue)}" required>
        </label>
      </div>
      <p class="form-error" id="billError" role="alert"></p>
      <div class="btn-row">
        <button class="btn primary" type="submit">${item ? 'Save changes' : `${icons.plus} Add`}</button>
        ${item ? '<button class="btn ghost" type="button" data-click="cancel-bill">Cancel</button>' : ''}
      </div>
    </form>
  </section>`;
}

export default {
  id: 'bills', label: 'Bills', icon: 'repeat',

  render(state) {
    const cur = state.settings.currency, custom = state.settings.customCategories || [];
    const all = state.settings.recurring || [];
    const today = todayStr();
    const item = editingId ? all.find((r) => r.id === editingId) : null;
    const rows = sortByDue(all).filter((r) => filter === 'all' || r.kind === filter);
    const t = recurringTotals(all);
    const dueSoon = all.filter((r) => ['overdue', 'today', 'soon'].includes(dueState(r.nextDue, today).state));

    return `
      <div class="stats">
        ${stat('expense', 'Per month', money(t.perMonth, cur), 'all bills & subscriptions')}
        ${stat('balance', 'Per year', money(t.perYear, cur), 'if nothing changes')}
        ${stat('projected', 'Due soon', String(dueSoon.length), 'overdue or within 7 days')}
      </div>
      ${formCard(state, item)}
      <div class="chips">${CHIPS.map(([v, l]) =>
        `<button class="chip ${filter === v ? 'on' : ''}" data-click="bill-filter" data-value="${v}" aria-pressed="${filter === v}">${l}</button>`).join('')}</div>
      <section class="card">
        <h3>Your list</h3>
        ${rows.length
          ? `<ul class="tx-list bill-list">${rows.map((r) => itemRow(r, cur, custom, today)).join('')}</ul>
             <p class="muted">Yearly total of what is shown: ${esc(money(rows.reduce((n, r) => n + yearlyCost(r), 0), cur))}</p>`
          : '<p class="muted">Nothing here yet. Add rent, load, Wi-Fi or a subscription above and Pitalaan will remind you before it is due.</p>'}
      </section>`;
  },

  submit: {
    'save-bill': async (form, ctx) => {
      const f = new FormData(form);
      const result = await saveRecurring(Object.fromEntries(f), editingId);
      if (!result.ok) { form.querySelector('#billError').textContent = result.error; return; }
      toast(editingId ? 'Changes saved' : 'Added');
      editingId = null;
      ctx.refresh();
    },
  },

  click: {
    'bill-filter': (el, ctx) => { filter = el.dataset.value; ctx.refresh(); },
    'edit-bill': (el, ctx) => {
      editingId = el.dataset.id;
      ctx.refresh();
      const form = document.getElementById('billForm');
      form?.scrollIntoView?.({ block: 'start' });
      form?.querySelector('[name="name"]')?.focus();
    },
    'cancel-bill': (el, ctx) => { editingId = null; ctx.refresh(); },
    'pay-bill': async (el, ctx) => {
      const result = await payRecurring(el.dataset.id);
      if (!result.ok) return toast(result.error, 'error');
      toast(`Logged ${money(result.item.amount, ctx.state.settings.currency)} for ${result.item.name}`);
    },
    'delete-bill': async (el, ctx) => {
      const r = (ctx.state.settings.recurring || []).find((x) => x.id === el.dataset.id);
      if (!r || !confirm(`Delete “${r.name}”? Past payments you already logged stay in your records.`)) return;
      if (editingId === r.id) editingId = null;
      await deleteRecurring(r.id);
      toast('Deleted');
    },
  },
};

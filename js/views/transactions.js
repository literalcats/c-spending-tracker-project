/* =====================================================================
   views/transactions.js — the full list of records for the chosen
   day / week / month / year, with filter (All / Spent / Received),
   edit and delete. `filter` is local to this file: it only affects this screen.
   ===================================================================== */
import { inRange, periodRange } from '../calc.js';
import { anchorOf, periodOf } from '../models.js';
import { deleteTransaction } from '../store.js';
import { periodPicker } from '../ui/dom.js';
import { txRow } from '../ui/txRow.js';
import { openTxDialog } from '../ui/txDialog.js';
import { toast } from '../ui/toast.js';

let filter = 'all'; // 'all' | 'expense' | 'income'

const CHIPS = [['all', 'All'], ['expense', 'Spent'], ['income', 'Received']];

export default {
  id: 'transactions', label: 'Records', icon: 'list',

  render(state) {
    const cur = state.settings.currency, custom = state.settings.customCategories || [];
    const period = periodOf(state), day = anchorOf(state);
    const range = periodRange(period, day);
    const rows = inRange(state.transactions, range.from, range.to).filter((t) => filter === 'all' || t.type === filter);
    return `
      ${periodPicker({ period, day })}
      <div class="chips">${CHIPS.map(([v, l]) =>
        `<button class="chip ${filter === v ? 'on' : ''}" data-click="tx-filter" data-value="${v}" aria-pressed="${filter === v}">${l}</button>`).join('')}</div>
      <section class="card">
        ${rows.length
          ? `<ul class="tx-list">${rows.map((t) => txRow(t, cur, true, custom)).join('')}</ul>`
          : '<p class="muted">No records here yet. Tap the + button to add one.</p>'}
      </section>`;
  },

  click: {
    'tx-filter': (el, ctx) => { filter = el.dataset.value; ctx.refresh(); },
    'edit-tx': (el, ctx) => {
      const t = ctx.state.transactions.find((x) => x.id === el.dataset.id);
      if (t) openTxDialog(t);
    },
    'delete-tx': async (el) => {
      if (!confirm('Delete this record? This cannot be undone.')) return;
      await deleteTransaction(el.dataset.id);
      toast('Deleted');
    },
  },
};

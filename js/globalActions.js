/* =====================================================================
   globalActions.js — actions that work on EVERY screen (the + button,
   theme switch, install button, and the Day/Week/Month/Year picker).
   Screen-specific actions live inside their own file in views/.
   An element triggers one of these with  data-click="name"  or
   data-change="name". main.js turns these tables into lookup Maps.
   ===================================================================== */
import { getState, saveSetting, setPeriod, shiftPeriod, goToday, setFromInput } from './store.js';
import { promptInstall } from './ui/install.js';
import { openTxDialog } from './ui/txDialog.js';
import { toast } from './ui/toast.js';

export const globalClick = {
  'add-tx': () => openTxDialog(),
  'toggle-theme': () => saveSetting('theme', getState().settings.theme === 'dark' ? 'light' : 'dark'),
  'install': () => promptInstall(),
  'set-period': (el) => setPeriod(el.dataset.value),
  'period-prev': () => shiftPeriod(-1),
  'period-next': () => shiftPeriod(1),
  'period-today': () => goToday(),
};

export const globalChange = {
  // The date / month / year box. A typed value that is not real redraws the screen so the box resets.
  'set-anchor': (el, ctx) => {
    if (el.value && !setFromInput(el.value)) { toast('That is not a valid date.', 'error'); ctx.refresh(); }
    else if (!el.value) ctx.refresh();
  },
};

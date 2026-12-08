/* =====================================================================
   ui/icons.js — all icons in one place (simple line icons as SVG text).
   Use them like:  ${icons.plus}
   ===================================================================== */
const svg = (inner) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const icons = {
  home: svg('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>'),
  list: svg('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  target: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>'),
  chart: svg('<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>'),
  data: svg('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'),
  repeat: svg('<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: svg('<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>'),
  install: svg('<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  left: svg('<path d="M15 6l-6 6 6 6"/>'),
  right: svg('<path d="M9 6l6 6-6 6"/>'),
};

// The Pitalaan mark: a gold coin with a sparkle. Gradient ids are unique to this one logo.
export const logo = `<svg class="logo" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
  <defs><linearGradient id="pitCoin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1b0"/><stop offset=".55" stop-color="#f2c94c"/><stop offset="1" stop-color="#b9841a"/></linearGradient></defs>
  <circle cx="15" cy="17" r="12" fill="url(#pitCoin)"/><circle cx="15" cy="17" r="9" fill="none" stroke="#8a5f0c" stroke-opacity=".55" stroke-width="1.2"/>
  <text x="15" y="22" text-anchor="middle" font-family="system-ui, sans-serif" font-size="14" font-weight="800" fill="#6b4608">₱</text>
  <path class="spark" d="M26 2l1.3 3.2L30.5 6.5l-3.2 1.3L26 11l-1.3-3.2L21.5 6.5l3.2-1.3z" fill="#fff6c8"/></svg>`;

// ==UserScript==
// @name         Better Gmail
// @namespace    better-gmail
// @version      0.4.1
// @description  Terracotta and forest colours for Gmail, no photo background. Colours only: reads no email, sends nothing.
// @homepageURL  https://github.com/Miche-Miche-Miche/Better-Gmail
// @updateURL    https://raw.githubusercontent.com/Miche-Miche-Miche/Better-Gmail/main/Better_Gmail.user.js
// @downloadURL  https://raw.githubusercontent.com/Miche-Miche-Miche/Better-Gmail/main/Better_Gmail.user.js
// @match        https://mail.google.com/*
// @run-at       document-start
// @noframes
// @grant        GM_registerMenuCommand
// ==/UserScript==

/* global __TEST__ */

(() => {
  'use strict';

  const KEY = 'better-gmail:mode'; // auto | light | dark | off
  const MODES = { auto: 'Follow the computer', light: 'Light', dark: 'Dark', off: 'Off (normal Gmail)' };

  // [light, dark]
  const TOKENS = {
    'frame': ['#374038', '#1b211c'],
    'frame-high': ['#4b564c', '#2d362f'],
    'on-frame': ['#f0e5d6', '#f0e5d6'],
    'active': ['#97381a', '#97381a'],
    'cta': ['#c6712e', '#c6712e'],
    'on-cta': ['#24140b', '#24140b'],
    'surface': ['#faf4ea', '#252c26'],
    'row-unread': ['#ffffff', '#46554a'],
    'row-read': ['#ead9c5', '#1b211c'],
    'row-hover': ['#f3e6d5', '#2d362f'],
    'row-open': ['#fbf1e4', '#2f3a32'],
    'open-border': ['#97381a', '#f0e5d6'],
    'row-ticked': ['#e0c1a5', '#573420'],
    'text': ['#2e1d13', '#f0e5d6'],
    'text-2': ['#6b4a36', '#d4b99c'],
    // Inbox rows: who, what, preview, when
    'sender': ['#842e13', '#ffc890'],
    'subject': ['#24140b', '#ffffff'],
    'preview': ['#5f4434', '#dccbb8'],
    'info': ['#3f4c42', '#cdd7ca'],
    // The same four, faded, for read emails
    'sender-read': ['#4a3a30', '#cfc4b6'],
    'subject-read': ['#57443a', '#b8ad9f'],
    'preview-read': ['#6c584a', '#94877a'],
    'info-read': ['#4d5950', '#8f9b8c'],
    'line': ['#e0c1a5', '#435046'],
    'unread-bar': ['#b24912', '#e08a43'],
    'marker': ['#778074', '#f0e5d6'],
    // Emails, Compose and menus stay on cream paper in both modes.
    'paper': ['#fffaf2', '#fffaf2'],
    'paper-high': ['#f0e5d6', '#f0e5d6'],
    'on-paper': ['#2e1d13', '#2e1d13'],
    'send': ['#97381a', '#97381a'],
    'on-send': ['#fffaf2', '#fffaf2'],
  };

  const resolveMode = (setting, systemDark) =>
    setting === 'light' || setting === 'dark' || setting === 'off' ? setting : systemDark ? 'dark' : 'light';

  const vars = (i) => Object.entries(TOKENS).map(([k, v]) => `--bg-${k}:${v[i]}`).join(';');

  const CSS = `
@media screen {
  :root[data-bg-mode=light] { ${vars(0)} }
  :root[data-bg-mode=dark] { ${vars(1)} }

  /* Frame: plain colour, no photo */
  body, .wl { background: var(--bg-frame) !important; }
  .wl > *, .wq, .wp, .wo, .wn { display: none !important; }
  #gb form[role=search] { background: var(--bg-frame-high) !important; }
  #gb form[role=search] input { color: var(--bg-on-frame) !important; caret-color: var(--bg-on-frame); }
  #gb form[role=search] input::placeholder { color: var(--bg-on-frame) !important; opacity: .85; }
  #gb form[role=search] button svg { fill: var(--bg-on-frame) !important; color: var(--bg-on-frame) !important; }

  /* Sidebar */
  .T-I-KE.L3 { background-color: var(--bg-cta) !important; color: var(--bg-on-cta) !important; box-shadow: none !important; }
  .aeN .TO:hover { background-color: var(--bg-frame-high) !important; }
  .aeN .TO.nZ { background-color: var(--bg-active) !important; }
  .aeN .TO :is(.n0, .nU, .bsU, .CJ), .aeN .aAw { color: var(--bg-on-frame) !important; }

  /* Email list */
  .nH.bkK > .nH { background-color: var(--bg-surface) !important; color: var(--bg-text) !important; }
  .bkK :is(.Dj, .Dj span, .apb, .aiD, .aiD span, .l6, .l6 span, .ma, .l9):not(.UG *) { color: var(--bg-text-2) !important; }
  tr.zA { background-color: var(--bg-row-unread) !important; box-shadow: inset 0 -1px 0 var(--bg-line) !important; }
  tr.zA.zE { box-shadow: inset 6px 0 0 var(--bg-unread-bar), inset 0 -1px 0 var(--bg-line) !important; }
  tr.zA.yO { background-color: var(--bg-row-read) !important; }
  tr.zA.yO:hover { background-color: var(--bg-row-hover) !important; }
  /* Open: border all around. Ticked: brown fill. */
  tr.zA.aps { background-color: var(--bg-row-open) !important; box-shadow: inset 0 0 0 2px var(--bg-open-border) !important; }
  tr.zA.x7 { background-color: var(--bg-row-ticked) !important; }
  tr.zA :is(.xT, .y6, .xY):not(.at *) { color: var(--bg-text) !important; }
  tr.zA :is(.yW, .yW span) { color: var(--bg-sender) !important; }
  tr.zA :is(.bog, .bog span) { color: var(--bg-subject) !important; }
  tr.zA :is(.y2, .y2 span, .Zt) { color: var(--bg-preview) !important; }
  tr.zA :is(.xW, .xW span) { color: var(--bg-info) !important; }
  tr.zA.zE :is(.xW, .xW span) { color: var(--bg-sender) !important; }
  /* Read: neutral, never amber. Faded until hovered, open or ticked. */
  tr.zA.yO {
    & :is(.yW, .yW span) { color: var(--bg-subject) !important; }
    &:not(.x7, .aps, :hover) {
      & :is(.yW, .yW span) { color: var(--bg-sender-read) !important; }
      & :is(.bog, .bog span) { color: var(--bg-subject-read) !important; }
      & :is(.y2, .y2 span, .Zt) { color: var(--bg-preview-read) !important; }
      & :is(.xW, .xW span) { color: var(--bg-info-read) !important; }
      & .at { filter: saturate(.4); }
    }
  }
  :root[data-bg-mode=dark] tr.zA.yO:not(.x7, .aps, :hover) .at { filter: saturate(.4) brightness(.75); }
  tr.zA.btb:not(.aps) .PF::before { background-color: var(--bg-marker) !important; }

  /* Gmail's list icons are dark pictures: turn them cream in dark mode */
  :root[data-bg-mode=dark] .bkK :is(.T-Jo, .T-I-J3, .G-asx, .yE, .xL, .aiz, .bqX, .T-KT:not(.T-KT-Jp)):not(.UG *) {
    filter: brightness(0) invert(.88) sepia(.25);
  }

  /* Search filter chips and the "Advanced search" link */
  .bkK .HW { background-color: var(--bg-row-unread) !important; border-color: var(--bg-marker) !important; }
  .bkK .HW, .bkK .HW * { color: var(--bg-text) !important; }
  .bkK .HW svg { fill: currentColor !important; }
  .bkK .HW.bws { background-color: var(--bg-active) !important; border-color: var(--bg-active) !important; }
  .bkK .HW.bws, .bkK .HW.bws * { color: var(--bg-on-frame) !important; }
  /* "Showing most recent" above search results */
  .bkK .bzc-Uw-LV-Zr button { background-color: var(--bg-row-unread) !important; }
  .bkK .bzc-Uw-LV-Zr button, .bkK .bzc-Uw-LV-Zr button * { color: var(--bg-text) !important; }
  .bkK .bzc-Uw-LV-Zr button svg { fill: currentColor !important; }
  .bkK .N5, .bkK .N5 * { color: var(--bg-sender) !important; }

  /* Settings pages: cream paper in both modes */
  :root[data-bg-view=settings] .nH.bkK > .nH { background-color: var(--bg-paper) !important; color: var(--bg-on-paper) !important; }
  :root[data-bg-view=settings] .bkK :is(.T-Jo, .T-I-J3, .G-asx, .yE, .aiz) { filter: none !important; }

  /* Open email */
  .UG, .UG .iY, .UG .btDi4d, .UG .nr.wR { background-color: var(--bg-paper) !important; }

  /* Compose */
  .Hd .aaZ, .Hd .aGb, .Hd .agP, .Hd .qz, .Hd .Ap, .Hd .aDj { background-color: var(--bg-paper) !important; }
  .Hd .aCk, .Hd .Hp { background-color: var(--bg-paper-high) !important; }
  .Hd .Hp :is(h2, .aYF, span) { color: var(--bg-on-paper) !important; }
  .aX .J-Z { background-color: var(--bg-paper-high) !important; }
  .T-I-atl.L3 { background-color: var(--bg-send) !important; color: var(--bg-on-send) !important; }

  /* Menus */
  .J-M { background-color: var(--bg-paper) !important; }
  .J-M .J-N-JT { background-color: var(--bg-paper-high) !important; }
}`;

  if (typeof __TEST__ !== 'undefined') { __TEST__({ TOKENS, resolveMode, CSS }); return; }

  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const read = () => { const v = localStorage.getItem(KEY); return Object.hasOwn(MODES, v ?? '') ? v : 'auto'; };

  const style = document.createElement('style');
  style.id = 'better-gmail';
  style.textContent = CSS;
  (document.head ?? root).append(style);

  const apply = () => {
    const mode = resolveMode(read(), system.matches);
    style.disabled = mode === 'off';
    root.dataset.bgMode = mode;
  };
  const markView = () => { root.dataset.bgView = location.hash.startsWith('#settings') ? 'settings' : 'mail'; };
  apply();
  markView();
  addEventListener('hashchange', markView);
  system.addEventListener('change', apply);

  for (const [mode, label] of Object.entries(MODES)) {
    GM_registerMenuCommand(`Colours: ${label}`, () => { localStorage.setItem(KEY, mode); apply(); });
  }
})();

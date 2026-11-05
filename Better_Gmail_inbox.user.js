// ==UserScript==
// @name         Better Gmail inbox
// @namespace    local.gmail.better-gmail-inbox
// @version      0.3.0
// @description  Better Gmail inbox (experimental): with Multiple inboxes, puts the main inbox on the right and previews clicked conversations read-only in a pane below it.
// @homepageURL  https://github.com/Miche-Miche-Miche/Better-Gmail-Inbox
// @supportURL   https://github.com/Miche-Miche-Miche/Better-Gmail-Inbox/issues
// @match        https://mail.google.com/*
// @run-at       document-idle
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/Miche-Miche-Miche/Better-Gmail-Inbox/main/Better_Gmail_Inbox.user.js
// @downloadURL  https://raw.githubusercontent.com/Miche-Miche-Miche/Better-Gmail-Inbox/main/Better_Gmail_Inbox.user.js
// ==/UserScript==

/*
Better Gmail inbox (experimental) improves Gmail's "Multiple inboxes" layout
(position "Right of the inbox").

- Columns: your Multiple Inboxes sections appear on the left and the main
  inbox on the right. This is a visual change only; Gmail's elements are not
  moved, so clicks, drag-and-drop and keyboard shortcuts keep working.
- Reading pane: on the Inbox view, a plain click on a conversation shows a
  read-only preview in a pane below the main inbox, instead of replacing the
  page. The preview is Gmail's own print view of the conversation, shown in a
  frame where no scripts can run. Links in it open in a new tab. To reply,
  archive or label, use "Open full view" or the inbox row's own buttons.
- Drag the pane's top edge, or focus it and use the arrow keys, to resize it.
  "Close" or Esc hides it.

Unchanged: Ctrl/Cmd/Shift/Alt-clicks, checkboxes, stars, hover actions, links,
drag-and-drop and keyboard opening (Enter or "o"). Labels, search and other
views are not affected. Nothing is sent, archived or changed by this script.

Better Gmail inbox replaces the earlier "Gmail Reading Pane Below Inbox"
script: keep only Better Gmail inbox enabled. It also includes the column swap,
so do not run the separate "Gmail Multiple Inboxes on the Left" script either;
if it is found, the built-in swap is skipped.

MAINTAINERS: Update this introduction and the changelog after every significant
change so they describe what the script currently does.

CHANGELOG
0.3.0 - Renamed to Better Gmail inbox (name, namespace and console messages).
        Tampermonkey installs this as a new script; remove the old
        "Gmail Reading Pane Below Inbox" entry. Behaviour is unchanged.
0.2.1 - Published as Better Gmail inbox: update and download addresses point
        to Better_Gmail_Inbox.user.js on the repository's main branch.
0.2.0 - Read-only print-view preview replaces the embedded second Gmail; the
        pane sits below the main inbox column only; column swap included
        (logic from "Gmail Multiple Inboxes on the Left" 1.0.0).
0.1.1 - Frame check no longer compares window objects, which a userscript
        manager may wrap; logs one "started" line per page load.
0.1.0 - Initial experimental release.

HOW IT WORKS (read this if Gmail changes its page structure)
1. Columns: the leftmost visible thread list (role="grid") is the main inbox;
   a thread list entirely to its right is a Multiple Inboxes section. The two
   children of their lowest shared container are the columns. They are tagged
   with data-gmrp-swap-* attributes and swapped with CSS (flex/grid "order",
   table direction, or a block converted to flex). The swap is measured
   afterwards and undone if it did not work.
2. Clicks: a capture-phase click listener recognises conversation rows
   (CONFIG.ROW_SELECTORS), ignores controls inside them
   (CONFIG.INTERACTIVE_SELECTOR) and reads the row's thread ID
   (data-thread-id "thread-f:<number>", or data-legacy-thread-id).
3. Preview: a new frame per conversation loads
   "<account>?view=pt&search=all&permthid=thread-f:<number>" with the sandbox
   in CONFIG.FRAME_SANDBOX (no scripts; popups allowed for links). The loaded
   page is checked before it is shown.
4. Placement: the pane is fixed to the bottom of the main inbox column's
   scrolling area and matches that column's width (CONFIG.PANE_SPAN). While it
   is open, that scrolling area gets extra bottom padding.
To diagnose, set CONFIG.DEBUG to true and look for "[Better Gmail inbox]" in
the browser console.

KNOWN LIMITS
- Read-only: no reply, archive or labels inside the pane.
- Whether opening a preview marks a conversation as read is decided by Gmail
  and has not been verified.
- The preview shows Gmail's print layout, including its print header.
*/

(function () {
  'use strict';

  // Never run inside a frame (for example the preview). frameElement is null in
  // the top window; window.top is not compared because a userscript manager may
  // wrap the window object. The try/catch only guards older browsers.
  try {
    if (window.frameElement) return;
  } catch (error) {
    return;
  }

  const LOG_PREFIX = '[Better Gmail inbox]';
  const VERSION = '0.3.0';

  // Guard against duplicate execution (for example two installed copies).
  // Internal names keep the "gmrp" prefix from the script's earlier name on
  // purpose: the shared run marker stops this script and an old "Gmail Reading
  // Pane Below Inbox" copy from both running, and the stored pane height is
  // kept. They are not shown to users.
  const RUN_FLAG = 'data-gmrp-script';
  if (document.documentElement.hasAttribute(RUN_FLAG)) return;
  document.documentElement.setAttribute(RUN_FLAG, VERSION);

  // Run marker of the separate "Gmail Multiple Inboxes on the Left" script.
  const SEPARATE_SWAP_FLAG = 'data-gmi-left-script';

  const CONFIG = Object.freeze({
    // Show Multiple Inboxes on the left and the main inbox on the right.
    SWAP_COLUMNS: true,
    // 'main-column': pane under the main inbox only; 'all-columns': full width.
    PANE_SPAN: 'main-column',
    // Thread lists (ARIA role) and conversation rows. "zA" is a generated
    // Gmail class that has been stable for years; roles are the fallback.
    LIST_SELECTORS: Object.freeze(['table[role="grid"]', 'div[role="grid"]']),
    ROW_FALLBACK_SELECTOR: 'tr.zA',
    ROW_SELECTORS: Object.freeze(['tr.zA', 'tr[role="row"]']),
    // Thread IDs on a row: "thread-f:<decimal>" and its hexadecimal form.
    THREAD_ID_ATTRIBUTE: 'data-thread-id',
    THREAD_F_PATTERN: /thread-f:(\d{6,25})/,
    LEGACY_ID_ATTRIBUTE: 'data-legacy-thread-id',
    LEGACY_ID_PATTERN: /^[0-9a-f]{12,20}$/i,
    // Clicks on these (inside a row) keep Gmail's normal behaviour: checkbox,
    // star, importance marker, hover actions and real links. role="link" is
    // deliberately absent: Gmail uses it on the row's own subject area.
    INTERACTIVE_SELECTOR: 'a, button, input, select, textarea, label, [role="button"], ' +
      '[role="checkbox"], [role="switch"], [role="menuitem"], ' +
      '[role="option"], [data-tooltip], [contenteditable="true"]',
    EXCLUDED_ANCESTOR_SELECTORS: Object.freeze(['[role="navigation"]', '[role="dialog"]']),
    // Route for "Open full view".
    THREAD_ROUTE_PREFIX: '#inbox/',
    // Preview frame sandbox: allow-same-origin lets this script check and tidy
    // the loaded page; no allow-scripts, so the print page cannot run scripts or
    // open the print dialog; popups let links open in a new, unsandboxed tab.
    FRAME_SANDBOX: 'allow-same-origin allow-popups allow-popups-to-escape-sandbox',
    // After this many failed previews in a row, clicks open normally again
    // until Gmail is reloaded.
    MAX_PREVIEW_FAILURES: 3,
    // Message shown if a preview takes this long (milliseconds).
    PREVIEW_SLOW_MS: 15000,
    // A conversation address ends in a long ID; inbox pages ("#inbox/p2") do not.
    THREAD_HASH_PATTERN: /\/[A-Za-z0-9_-]{12,}(\?.*)?$/,
    // Inbox view: "", "#inbox", "#inbox/p2", "#inbox?…".
    INBOX_HASH_PATTERN: /^(#inbox)?([/?]|$)/,
    // Gmail mail UI paths: /mail/ or /mail/u/<n>/.
    MAIL_PATH_PATTERN: /^\/mail\/(u\/\d+\/)?$/,
    // Pane size (pixels unless stated).
    DEFAULT_HEIGHT_RATIO: 0.45, // Share of the window height for the first open.
    MIN_HEIGHT_PX: 160,
    MIN_LIST_HEIGHT_PX: 120,    // Inbox space always left visible above the pane.
    KEY_STEP_PX: 40,            // Arrow-key resize step.
    HEIGHT_STORAGE_KEY: 'gmrp.heightPx',
    // Above Gmail's page content; intended to stay below menus and compose.
    Z_INDEX: 900,
    // Column detection (pixels): ignore tiny lists; rounding allowance.
    MIN_LIST_WIDTH_PX: 150,
    TOLERANCE_PX: 8,
    // If the shared column container is a plain block, convert it to flex so
    // the swap can work; reverted automatically if the layout breaks.
    ALLOW_FORCED_FLEX: true,
    MAX_HEIGHT_GROWTH_RATIO: 1.5,
    // Gmail mutates constantly; checks are throttled (milliseconds).
    CHECK_INTERVAL_MS: 250,
    // Verbose console diagnostics. They never include email content.
    DEBUG: false,
  });

  const IDS = Object.freeze({ STYLE: 'gmrp-style', PANE: 'gmrp-pane', PREVIEW_STYLE: 'gmrp-preview-style' });
  const ATTR = Object.freeze({
    SWAP_CONTAINER: 'data-gmrp-swap-container', // flex | grid | forced-flex | table-row
    SWAP_COLUMN: 'data-gmrp-swap-col',          // first | last | cell
    SWAP_TABLE: 'data-gmrp-swap-table',         // rtl-from-ltr | ltr-from-rtl
    SCROLL: 'data-gmrp-scroll',
    ACTIVE: 'data-gmrp-active',
    SHOWN: 'data-gmrp-shown',
  });
  const SWAP_ATTRS = Object.freeze([ATTR.SWAP_CONTAINER, ATTR.SWAP_COLUMN, ATTR.SWAP_TABLE]);
  const PAD_VARIABLE = '--gmrp-pad';

  // !important is needed because Gmail sets layout with high-specificity
  // generated classes and sometimes inline styles.
  const CSS_TEXT = `
[${ATTR.SWAP_CONTAINER}="flex"] > [${ATTR.SWAP_COLUMN}="first"],
[${ATTR.SWAP_CONTAINER}="grid"] > [${ATTR.SWAP_COLUMN}="first"],
[${ATTR.SWAP_CONTAINER}="forced-flex"] > [${ATTR.SWAP_COLUMN}="first"] { order: -1 !important; }
[${ATTR.SWAP_CONTAINER}="flex"] > [${ATTR.SWAP_COLUMN}="last"],
[${ATTR.SWAP_CONTAINER}="grid"] > [${ATTR.SWAP_COLUMN}="last"],
[${ATTR.SWAP_CONTAINER}="forced-flex"] > [${ATTR.SWAP_COLUMN}="last"] { order: 1 !important; }
[${ATTR.SWAP_CONTAINER}="forced-flex"] {
  display: flex !important; flex-direction: row !important;
  flex-wrap: nowrap !important; align-items: flex-start !important;
}
[${ATTR.SWAP_CONTAINER}="forced-flex"] > [${ATTR.SWAP_COLUMN}] { float: none !important; }
table[${ATTR.SWAP_TABLE}="rtl-from-ltr"] { direction: rtl !important; }
table[${ATTR.SWAP_TABLE}="rtl-from-ltr"] > :is(thead, tbody, tfoot) > tr > :is(td, th),
table[${ATTR.SWAP_TABLE}="rtl-from-ltr"] > tr > :is(td, th) { direction: ltr !important; }
table[${ATTR.SWAP_TABLE}="ltr-from-rtl"] { direction: ltr !important; }
table[${ATTR.SWAP_TABLE}="ltr-from-rtl"] > :is(thead, tbody, tfoot) > tr > :is(td, th),
table[${ATTR.SWAP_TABLE}="ltr-from-rtl"] > tr > :is(td, th) { direction: rtl !important; }

#${IDS.PANE} {
  position: fixed; z-index: ${CONFIG.Z_INDEX}; box-sizing: border-box;
  display: flex; flex-direction: column;
  background: #fff; color: #202124; color-scheme: light;
  border-top: 1px solid rgba(0, 0, 0, 0.24);
  box-shadow: 0 -2px 6px rgba(0, 0, 0, 0.15);
  font: 13px/1.4 Roboto, Arial, sans-serif;
}
#${IDS.PANE}[hidden] { display: none !important; }
#${IDS.PANE} .gmrp-handle { flex: 0 0 8px; cursor: ns-resize; touch-action: none; }
#${IDS.PANE} .gmrp-handle:hover,
#${IDS.PANE} .gmrp-handle:focus-visible { background: rgba(26, 115, 232, 0.35); outline: none; }
#${IDS.PANE} .gmrp-bar { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 2px 8px 4px; }
#${IDS.PANE} .gmrp-title { flex: 1 1 auto; font-weight: 500; }
#${IDS.PANE} .gmrp-bar button {
  font: inherit; padding: 4px 10px; cursor: pointer;
  background: #fff; color: #202124; border: 1px solid rgba(0, 0, 0, 0.3); border-radius: 4px;
}
#${IDS.PANE} .gmrp-bar button:focus-visible { outline: 2px solid #1a73e8; outline-offset: 1px; }
#${IDS.PANE} .gmrp-body { position: relative; flex: 1 1 auto; min-height: 0; }
#${IDS.PANE} .gmrp-frame { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; visibility: hidden; }
#${IDS.PANE} .gmrp-frame[${ATTR.SHOWN}] { visibility: visible; }
#${IDS.PANE} .gmrp-status { padding: 16px; color: #5f6368; }
#${IDS.PANE} .gmrp-status:empty { display: none; }
#${IDS.PANE}.gmrp-dragging .gmrp-frame { pointer-events: none; }
[${ATTR.SCROLL}] { padding-bottom: var(${PAD_VARIABLE}, 0px) !important; }
[${ATTR.ACTIVE}] { outline: 2px solid #1a73e8 !important; outline-offset: -2px; }
`;

  // Applied inside the preview frame: fit the print view to the pane width.
  const PREVIEW_CSS = 'body { margin: 8px !important; } img { max-width: 100% !important; }';

  let swapState = null;       // { container, wasLeft, wasRight, table }
  const failedContainers = new WeakSet();
  let ui = null;              // { pane, handle, status, body }
  let frame = null;           // Current preview frame.
  let slowTimer = 0;
  let previewFailures = 0;
  let previewDisabled = false;
  let paneOpen = false;
  let current = null;         // { threadF, legacy } of the previewed conversation.
  let paneHeight = readStoredHeight();
  let lastMaxHeight = Infinity;
  let markedScrollers = new Set();
  let activeRow = null;
  let checkTimer = 0;
  let drag = null;
  const reported = new Set();

  function debug(...args) {
    if (CONFIG.DEBUG) console.debug(LOG_PREFIX, ...args);
  }

  // Each distinct problem is reported once, to avoid flooding the console.
  function warnOnce(message) {
    if (reported.has(message)) return;
    reported.add(message);
    console.warn(LOG_PREFIX, message);
  }

  // ---------- Routes ----------

  function isMailPath() {
    return CONFIG.MAIL_PATH_PATTERN.test(window.location.pathname);
  }

  // Inbox list only; an open conversation ("#inbox/<id>") does not count.
  function isInboxListRoute() {
    const hash = window.location.hash;
    return isMailPath() && CONFIG.INBOX_HASH_PATTERN.test(hash) && !CONFIG.THREAD_HASH_PATTERN.test(hash);
  }

  // ---------- Styles ----------

  // Prefers a constructed stylesheet (less exposed to a strict style Content
  // Security Policy); falls back to <style> where the sandbox cannot adopt it.
  function installStyles(doc, id, cssText) {
    if (doc.getElementById(id)) return;
    try {
      const view = doc.defaultView;
      const Sheet = view && view.CSSStyleSheet;
      if ('adoptedStyleSheets' in doc && typeof Sheet === 'function' &&
          typeof Sheet.prototype.replaceSync === 'function') {
        const sheet = new Sheet();
        sheet.replaceSync(cssText);
        doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
        const marker = doc.createElement('meta'); // Records installation.
        marker.id = id;
        (doc.head || doc.documentElement).appendChild(marker);
        return;
      }
    } catch (error) {
      debug('Constructed stylesheet unavailable; using <style>.', error && error.name);
    }
    const style = doc.createElement('style');
    style.id = id;
    style.textContent = cssText;
    (doc.head || doc.documentElement).appendChild(style);
  }

  // ---------- Thread lists and columns ----------

  function isVisibleRect(rect) {
    return rect.width > 0 && rect.height > 0;
  }

  function isExcluded(el) {
    return CONFIG.EXCLUDED_ANCESTOR_SELECTORS.some((selector) => el.closest(selector));
  }

  function collectThreadLists() {
    const found = new Set();
    for (const selector of CONFIG.LIST_SELECTORS) {
      for (const el of document.querySelectorAll(selector)) found.add(el);
    }
    if (CONFIG.ROW_FALLBACK_SELECTOR) {
      for (const row of document.querySelectorAll(CONFIG.ROW_FALLBACK_SELECTOR)) {
        const table = row.closest('table');
        if (table) found.add(table);
      }
    }
    const lists = [];
    for (const el of found) {
      // A list nested inside another candidate list does not count separately.
      let nested = false;
      for (const other of found) {
        if (other !== el && other.contains(el)) { nested = true; break; }
      }
      if (nested || isExcluded(el) || (ui && ui.pane.contains(el))) continue;
      const rect = el.getBoundingClientRect();
      if (isVisibleRect(rect) && rect.width >= CONFIG.MIN_LIST_WIDTH_PX) lists.push({ el, rect });
    }
    return lists;
  }

  function lowestCommonAncestor(a, b) {
    const ancestors = new Set();
    for (let node = a.parentElement; node; node = node.parentElement) ancestors.add(node);
    for (let node = b.parentElement; node; node = node.parentElement) {
      if (ancestors.has(node)) return node;
    }
    return null;
  }

  function childOf(container, descendant) {
    let node = descendant;
    while (node && node.parentElement !== container) node = node.parentElement;
    return node;
  }

  function overlapsVertically(a, b) {
    return a.top < b.bottom && a.bottom > b.top;
  }

  // In Gmail's natural layout, finds the main inbox column (left) and the
  // Multiple Inboxes column (right). Returns null unless both are side by side.
  function findColumns() {
    const lists = collectThreadLists();
    if (lists.length < 2) return null;
    lists.sort((x, y) => x.rect.left - y.rect.left);
    const main = lists[0];
    for (const candidate of lists.slice(1)) {
      if (candidate.rect.left < main.rect.right - CONFIG.TOLERANCE_PX) continue; // Same column.
      const container = lowestCommonAncestor(main.el, candidate.el);
      // Never reorder the page shell itself.
      if (!container || container === document.body || container === document.documentElement) continue;
      const wasLeft = childOf(container, main.el);
      const wasRight = childOf(container, candidate.el);
      if (!wasLeft || !wasRight || wasLeft === wasRight) continue;
      const leftRect = wasLeft.getBoundingClientRect();
      const rightRect = wasRight.getBoundingClientRect();
      if (rightRect.left < leftRect.right - CONFIG.TOLERANCE_PX) continue;
      if (!overlapsVertically(leftRect, rightRect)) continue;
      return { container, wasLeft, wasRight };
    }
    return null;
  }

  // ---------- Column swap ----------

  function chooseStrategy({ container, wasLeft, wasRight }) {
    const cs = window.getComputedStyle(container);
    const leftPos = window.getComputedStyle(wasLeft).position;
    const rightPos = window.getComputedStyle(wasRight).position;
    if (['absolute', 'fixed'].includes(leftPos) || ['absolute', 'fixed'].includes(rightPos)) {
      return { error: 'Columns are absolutely positioned; CSS order cannot swap them' };
    }
    const rtl = cs.direction === 'rtl';
    if (cs.display === 'flex' || cs.display === 'inline-flex') {
      if (cs.flexDirection !== 'row' && cs.flexDirection !== 'row-reverse') {
        return { error: `Unsupported flex-direction "${cs.flexDirection}"` };
      }
      // "first" in flex order is on the left only for LTR row or RTL row-reverse.
      return { kind: 'flex', startIsLeft: rtl === (cs.flexDirection === 'row-reverse') };
    }
    if (cs.display === 'grid' || cs.display === 'inline-grid') {
      // "order" affects only auto-placed grid items.
      const explicit = [wasLeft, wasRight].some((el) => window.getComputedStyle(el).gridColumnStart !== 'auto');
      if (explicit) return { error: 'Grid columns use explicit placement' };
      return { kind: 'grid', startIsLeft: !rtl };
    }
    if (cs.display === 'table-row') {
      const table = container.closest('table');
      if (!table) return { error: 'Table row has no table' };
      const tableRtl = window.getComputedStyle(table).direction === 'rtl';
      return { kind: 'table-row', table, tableValue: tableRtl ? 'ltr-from-rtl' : 'rtl-from-ltr' };
    }
    if (cs.display === 'block' && CONFIG.ALLOW_FORCED_FLEX) {
      return { kind: 'forced-flex', startIsLeft: !rtl };
    }
    return { error: `Unsupported container display "${cs.display}"` };
  }

  function applySwapStrategy({ container, wasLeft, wasRight }, strategy) {
    container.setAttribute(ATTR.SWAP_CONTAINER, strategy.kind);
    if (strategy.kind === 'table-row') {
      strategy.table.setAttribute(ATTR.SWAP_TABLE, strategy.tableValue);
      // Cell markers have no CSS effect; they let later checks detect re-renders.
      wasLeft.setAttribute(ATTR.SWAP_COLUMN, 'cell');
      wasRight.setAttribute(ATTR.SWAP_COLUMN, 'cell');
      return;
    }
    // The former right-hand column (Multiple Inboxes) must appear on the left.
    wasRight.setAttribute(ATTR.SWAP_COLUMN, strategy.startIsLeft ? 'first' : 'last');
    wasLeft.setAttribute(ATTR.SWAP_COLUMN, strategy.startIsLeft ? 'last' : 'first');
  }

  function clearSwapMarkers() {
    for (const name of SWAP_ATTRS) {
      for (const el of document.querySelectorAll(`[${name}]`)) el.removeAttribute(name);
    }
    swapState = null;
  }

  function hasSwapMarkers() {
    return SWAP_ATTRS.some((name) => document.querySelectorAll(`[${name}]`).length > 0);
  }

  // true = swapped, false = not swapped, null = cannot tell (hidden).
  function isSwapped(wasLeft, wasRight) {
    const leftRect = wasLeft.getBoundingClientRect();
    const rightRect = wasRight.getBoundingClientRect();
    if (!isVisibleRect(leftRect) || !isVisibleRect(rightRect)) return null;
    return rightRect.right <= leftRect.left + CONFIG.TOLERANCE_PX;
  }

  function swapStillApplies() {
    if (!swapState) return false;
    const { container, wasLeft, wasRight, table } = swapState;
    if (![container, wasLeft, wasRight].every((el) => el.isConnected)) return false;
    if (wasLeft.parentElement !== container || wasRight.parentElement !== container) return false;
    if (!container.hasAttribute(ATTR.SWAP_CONTAINER) || !wasLeft.hasAttribute(ATTR.SWAP_COLUMN) ||
        !wasRight.hasAttribute(ATTR.SWAP_COLUMN)) return false;
    if (table && (!table.isConnected || !table.hasAttribute(ATTR.SWAP_TABLE))) return false;
    return isSwapped(wasLeft, wasRight) !== false; // Hidden (null) is fine.
  }

  function runSwapCheck() {
    if (!CONFIG.SWAP_COLUMNS) return;
    if (document.documentElement.hasAttribute(SEPARATE_SWAP_FLAG)) {
      // Two swaps would undo each other.
      warnOnce('The separate "Gmail Multiple Inboxes on the Left" script is also running, ' +
        'so the built-in column swap is off. Switch the separate script off in Tampermonkey.');
      return;
    }
    if (!isInboxListRoute()) return;
    if (swapStillApplies()) return;
    // Stale markers are removed first, so the page returns to Gmail's natural
    // order before the columns are measured again.
    if (swapState || hasSwapMarkers()) clearSwapMarkers();

    const found = findColumns();
    if (!found || failedContainers.has(found.container)) return;
    const strategy = chooseStrategy(found);
    if (strategy.error) {
      failedContainers.add(found.container);
      warnOnce(`${strategy.error}; columns left unchanged.`);
      return;
    }
    const heightBefore = found.container.getBoundingClientRect().height;
    applySwapStrategy(found, strategy);
    const swapped = isSwapped(found.wasLeft, found.wasRight);
    const heightAfter = found.container.getBoundingClientRect().height;
    const heightOk = heightBefore <= 0 || heightAfter <= heightBefore * CONFIG.MAX_HEIGHT_GROWTH_RATIO + 1;
    if (swapped !== true || !heightOk) {
      clearSwapMarkers();
      failedContainers.add(found.container);
      warnOnce(`Column swap could not be verified (strategy "${strategy.kind}", ` +
        `${swapped !== true ? 'columns not swapped' : 'layout grew too tall'}); columns left unchanged.`);
      return;
    }
    swapState = { container: found.container, wasLeft: found.wasLeft, wasRight: found.wasRight, table: strategy.table || null };
    debug(`Columns swapped using strategy "${strategy.kind}".`);
  }

  // The main inbox column: tracked by the swap, otherwise found in Gmail's
  // natural layout, otherwise the leftmost thread list.
  function mainColumnElement(lists) {
    if (swapState && swapState.wasLeft.isConnected) return swapState.wasLeft;
    // Swap markers without a tracked swap mean a re-render is in progress; the
    // columns' positions cannot be trusted until the next check.
    if (hasSwapMarkers()) return null;
    const found = findColumns();
    if (found) return found.wasLeft;
    const sorted = lists.slice().sort((x, y) => x.rect.left - y.rect.left);
    return sorted.length ? sorted[0].el : null;
  }

  // ---------- Conversation rows ----------

  function matchesAny(el, selectors) {
    return selectors.some((selector) => el.matches(selector));
  }

  function closestList(row) {
    for (const selector of CONFIG.LIST_SELECTORS) {
      const list = row.closest(selector);
      if (list) return list;
    }
    return row.matches(CONFIG.ROW_FALLBACK_SELECTOR) ? row.closest('table') : null;
  }

  function findRow(target) {
    const row = target.closest('tr');
    if (!row || !matchesAny(row, CONFIG.ROW_SELECTORS)) return null;
    const list = closestList(row);
    if (!list || isExcluded(list)) return null;
    return row;
  }

  function attributeFrom(row, name) {
    const holder = row.hasAttribute(name) ? row : row.querySelector(`[${name}]`);
    return holder ? (holder.getAttribute(name) || '').trim() : '';
  }

  // Returns { threadF, legacy } with validated values, or null. The two IDs
  // are the same number in decimal and hexadecimal (confirmed on this Gmail).
  function readThreadIds(row) {
    const match = CONFIG.THREAD_F_PATTERN.exec(attributeFrom(row, CONFIG.THREAD_ID_ATTRIBUTE));
    const threadF = match ? match[1] : '';
    let legacy = attributeFrom(row, CONFIG.LEGACY_ID_ATTRIBUTE);
    if (!CONFIG.LEGACY_ID_PATTERN.test(legacy)) legacy = '';
    if (!legacy && threadF && typeof BigInt === 'function') {
      const derived = BigInt(threadF).toString(16);
      if (CONFIG.LEGACY_ID_PATTERN.test(derived)) legacy = derived;
    }
    return threadF || legacy ? { threadF, legacy } : null;
  }

  function accountBase() {
    return window.location.origin + window.location.pathname;
  }

  // Gmail's print view of the conversation (both forms were confirmed to load).
  function previewUrl(ids) {
    if (ids.threadF) {
      return `${accountBase()}?view=pt&search=all&permthid=${encodeURIComponent(`thread-f:${ids.threadF}`)}`;
    }
    return `${accountBase()}?ui=2&view=pt&search=all&th=${encodeURIComponent(ids.legacy)}`;
  }

  function onDocumentClick(event) {
    if (previewDisabled || event.defaultPrevented) return;
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (!isInboxListRoute()) return;
    const target = event.target;
    if (!target || target.nodeType !== 1) return;
    if (ui && ui.pane.contains(target)) return;
    const row = findRow(target);
    if (!row) return;
    // Controls inside the row (checkbox, star, hover actions…) stay native.
    const control = target.closest(CONFIG.INTERACTIVE_SELECTOR);
    if (control && control !== row && row.contains(control)) return;
    const ids = readThreadIds(row);
    if (!ids) {
      warnOnce('Conversation row has no usable thread ID; Gmail opened it normally.');
      return;
    }
    // Stop Gmail's own row handler so the inbox is not replaced.
    event.preventDefault();
    event.stopImmediatePropagation();
    openPreview(ids, row);
  }

  // ---------- Pane UI ----------

  function makeButton(label, className, accessibleName) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    if (accessibleName) button.setAttribute('aria-label', accessibleName);
    return button;
  }

  function ensurePane() {
    if (ui) return ui;
    const pane = document.createElement('section');
    pane.id = IDS.PANE;
    pane.setAttribute('aria-label', 'Reading pane');
    pane.hidden = true;

    const handle = document.createElement('div');
    handle.className = 'gmrp-handle';
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'horizontal');
    handle.setAttribute('aria-label', 'Resize reading pane');
    handle.tabIndex = 0;

    const bar = document.createElement('div');
    bar.className = 'gmrp-bar';
    const title = document.createElement('span');
    title.className = 'gmrp-title';
    title.textContent = 'Preview (read-only)';
    const fullButton = makeButton('Open full view', 'gmrp-full');
    const closeButton = makeButton('Close', 'gmrp-close', 'Close reading pane');
    bar.append(title, fullButton, closeButton);

    const body = document.createElement('div');
    body.className = 'gmrp-body';
    const status = document.createElement('div');
    status.className = 'gmrp-status';
    status.setAttribute('role', 'status');
    body.appendChild(status);

    pane.append(handle, bar, body);
    document.body.appendChild(pane);

    fullButton.addEventListener('click', openFullView);
    closeButton.addEventListener('click', closePane);
    // Keys pressed on the pane's own controls must not reach Gmail's global
    // shortcuts (for example "e" would archive the selected inbox items).
    pane.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') closePane();
    });
    handle.addEventListener('keydown', onHandleKey);
    handle.addEventListener('pointerdown', onHandlePointerDown);
    handle.addEventListener('pointermove', onHandlePointerMove);
    handle.addEventListener('pointerup', onHandlePointerEnd);
    handle.addEventListener('pointercancel', onHandlePointerEnd);

    ui = { pane, handle, status, body };
    return ui;
  }

  function setStatus(text) {
    if (ui && ui.status.textContent !== text) ui.status.textContent = text;
  }

  function markActiveRow(row) {
    if (activeRow && activeRow !== row) activeRow.removeAttribute(ATTR.ACTIVE);
    activeRow = row || null;
    if (activeRow) activeRow.setAttribute(ATTR.ACTIVE, '');
  }

  // ---------- Preview ----------

  function openPreview(ids, row) {
    ensurePane();
    current = ids;
    markActiveRow(row);
    paneOpen = true;
    loadPreviewFrame(previewUrl(ids));
    applyLayout();
    debug('Opened preview.');
  }

  // A new frame per conversation: no leftover state from the previous one,
  // and no extra browser history entries (unlike changing a frame's address).
  function loadPreviewFrame(url) {
    if (frame) frame.remove();
    const next = document.createElement('iframe');
    next.className = 'gmrp-frame';
    next.title = 'Conversation preview (read-only)';
    next.setAttribute('sandbox', CONFIG.FRAME_SANDBOX); // Must be set before loading.
    next.addEventListener('load', () => onPreviewLoad(next));
    frame = next;
    setStatus('Loading preview…');
    window.clearTimeout(slowTimer);
    slowTimer = window.setTimeout(() => {
      if (frame === next && !next.hasAttribute(ATTR.SHOWN)) {
        setStatus('Still loading… If this continues, use "Open full view".');
      }
    }, CONFIG.PREVIEW_SLOW_MS);
    next.src = url;
    ui.body.appendChild(next);
  }

  function readFrameDocument(target) {
    try {
      const doc = target.contentDocument;
      if (!doc || !doc.documentElement) return null;
      if (doc.location.origin !== window.location.origin) return null;
      return doc;
    } catch (error) {
      return null; // Cross-origin error page, for example when framing is refused.
    }
  }

  // The print view must be a plain page with text: not a sign-in page and not
  // the full Gmail application.
  function looksLikePreview(doc) {
    const text = doc.body ? doc.body.textContent.trim() : '';
    return text.length > 0 &&
      !doc.querySelector('input[type="password"]') &&
      !doc.querySelector('[role="main"], [role="navigation"]');
  }

  // Links open in a new tab (allowed by the sandbox) instead of inside the pane.
  function preparePreviewDocument(doc) {
    const head = doc.head || doc.documentElement;
    let base = doc.querySelector('base');
    if (!base) {
      base = doc.createElement('base');
      head.insertBefore(base, head.firstChild);
    }
    base.setAttribute('target', '_blank');
    installStyles(doc, IDS.PREVIEW_STYLE, PREVIEW_CSS);
  }

  function onPreviewLoad(loaded) {
    if (loaded !== frame) return; // A newer preview replaced this one.
    const doc = readFrameDocument(loaded);
    if (doc && doc.location.href === 'about:blank') return; // Initial empty document.
    window.clearTimeout(slowTimer);
    if (doc && looksLikePreview(doc)) {
      previewFailures = 0;
      preparePreviewDocument(doc);
      loaded.setAttribute(ATTR.SHOWN, '');
      setStatus('');
      return;
    }
    loaded.removeAttribute(ATTR.SHOWN);
    previewFailures += 1;
    if (previewFailures >= CONFIG.MAX_PREVIEW_FAILURES) {
      previewDisabled = true;
      setStatus('Previews are not loading, so conversations open normally again until Gmail is reloaded. ' +
        'Use "Open full view" for this one.');
      warnOnce('Several previews failed; click interception is off until reload.');
    } else {
      setStatus('This preview could not be loaded. Use "Open full view".');
    }
  }

  function openFullView() {
    const ids = current;
    closePane();
    if (ids && ids.legacy) window.location.hash = CONFIG.THREAD_ROUTE_PREFIX + ids.legacy;
  }

  function closePane() {
    paneOpen = false;
    if (ui) ui.pane.hidden = true;
    if (frame) {
      frame.remove(); // Frees the preview; the next click loads a fresh one.
      frame = null;
    }
    window.clearTimeout(slowTimer);
    setStatus('');
    markActiveRow(null);
    clearScrollPadding();
  }

  // ---------- Layout ----------

  function findScroller(el) {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const overflowY = window.getComputedStyle(node).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return node;
    }
    return null;
  }

  function clearScrollPadding() {
    for (const el of markedScrollers) el.removeAttribute(ATTR.SCROLL);
    markedScrollers = new Set();
    document.documentElement.style.removeProperty(PAD_VARIABLE);
  }

  function clampHeight(height, maxHeight) {
    return Math.round(Math.max(CONFIG.MIN_HEIGHT_PX, Math.min(height, maxHeight)));
  }

  function hidePane() {
    if (ui) ui.pane.hidden = true;
    clearScrollPadding();
  }

  // Anchors: the main inbox column (default) or every visible thread list.
  function paneAnchors(lists) {
    if (CONFIG.PANE_SPAN === 'all-columns') return lists.map(({ el }) => el);
    const column = mainColumnElement(lists);
    return column ? [column] : [];
  }

  function applyLayout() {
    if (!ui) return;
    if (!paneOpen || !isInboxListRoute()) { hidePane(); return; }
    const lists = collectThreadLists();
    const anchors = paneAnchors(lists);
    if (!anchors.length) { hidePane(); return; } // Inbox not rendered (yet).

    let left = Infinity;
    let right = -Infinity;
    const scrollers = new Set();
    for (const anchor of anchors) {
      const rect = anchor.getBoundingClientRect();
      if (!isVisibleRect(rect)) continue;
      left = Math.min(left, rect.left);
      right = Math.max(right, rect.right);
      // Scroll area of the first thread list in this anchor (or of the anchor).
      const inner = lists.find(({ el }) => anchor === el || anchor.contains(el));
      const scroller = findScroller(inner ? inner.el : anchor);
      if (scroller) scrollers.add(scroller);
    }
    if (!(right > left)) { hidePane(); return; }

    let top = 0;
    let bottom = window.innerHeight;
    if (scrollers.size) {
      top = Infinity;
      bottom = 0;
      for (const scroller of scrollers) {
        const rect = scroller.getBoundingClientRect();
        top = Math.min(top, rect.top);
        bottom = Math.max(bottom, Math.min(rect.bottom, window.innerHeight));
      }
    }
    lastMaxHeight = Math.max(CONFIG.MIN_HEIGHT_PX, bottom - top - CONFIG.MIN_LIST_HEIGHT_PX);
    const height = clampHeight(paneHeight, lastMaxHeight);

    const style = ui.pane.style;
    const values = {
      left: `${Math.round(left)}px`,
      width: `${Math.round(right - left)}px`,
      bottom: `${Math.round(window.innerHeight - bottom)}px`,
      height: `${height}px`,
    };
    for (const [name, value] of Object.entries(values)) {
      if (style[name] !== value) style[name] = value;
    }
    ui.handle.setAttribute('aria-valuemin', String(CONFIG.MIN_HEIGHT_PX));
    ui.handle.setAttribute('aria-valuemax', String(Math.round(lastMaxHeight)));
    ui.handle.setAttribute('aria-valuenow', String(height));

    for (const el of markedScrollers) if (!scrollers.has(el)) el.removeAttribute(ATTR.SCROLL);
    for (const el of scrollers) if (!el.hasAttribute(ATTR.SCROLL)) el.setAttribute(ATTR.SCROLL, '');
    markedScrollers = scrollers;
    document.documentElement.style.setProperty(PAD_VARIABLE, `${height}px`);
    ui.pane.hidden = false;
  }

  // One throttled check for both features: the first trigger schedules it and
  // triggers during the wait are absorbed.
  function runChecks() {
    checkTimer = 0;
    runSwapCheck();
    if (paneOpen) applyLayout();
  }

  function scheduleCheck() {
    if (checkTimer) return;
    checkTimer = window.setTimeout(runChecks, CONFIG.CHECK_INTERVAL_MS);
  }

  // ---------- Resizing ----------

  function readStoredHeight() {
    let stored = NaN;
    try { stored = Number(window.localStorage.getItem(CONFIG.HEIGHT_STORAGE_KEY)); } catch (error) { /* storage blocked */ }
    return Number.isFinite(stored) && stored > 0 ? stored : Math.round(window.innerHeight * CONFIG.DEFAULT_HEIGHT_RATIO);
  }

  function setHeight(height, persist) {
    paneHeight = clampHeight(height, lastMaxHeight);
    applyLayout();
    if (!persist) return;
    try { window.localStorage.setItem(CONFIG.HEIGHT_STORAGE_KEY, String(paneHeight)); } catch (error) { /* storage blocked */ }
  }

  function onHandleKey(event) {
    const steps = { ArrowUp: paneHeight + CONFIG.KEY_STEP_PX, ArrowDown: paneHeight - CONFIG.KEY_STEP_PX,
      Home: CONFIG.MIN_HEIGHT_PX, End: lastMaxHeight };
    if (!(event.key in steps)) return;
    event.preventDefault();
    setHeight(steps[event.key], true);
  }

  function onHandlePointerDown(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    // Pointer capture keeps the drag working while the pointer is over the frame.
    try { ui.handle.setPointerCapture(event.pointerId); } catch (error) { /* unsupported */ }
    drag = { startY: event.clientY, startHeight: paneHeight };
    ui.pane.classList.add('gmrp-dragging');
  }

  function onHandlePointerMove(event) {
    if (!drag) return;
    setHeight(drag.startHeight + (drag.startY - event.clientY), false);
  }

  function onHandlePointerEnd() {
    if (!drag) return;
    drag = null;
    ui.pane.classList.remove('gmrp-dragging');
    setHeight(paneHeight, true);
  }

  // ---------- Start ----------

  function start() {
    if (!document.body) {
      warnOnce('Page body not available; script not started.');
      return;
    }
    console.info(LOG_PREFIX, `v${VERSION} started.`);
    installStyles(document, IDS.STYLE, CSS_TEXT);
    // Capture phase on window runs before Gmail's handlers on the page, so a
    // handled click can be stopped before Gmail replaces the inbox.
    window.addEventListener('click', onDocumentClick, true);
    // Only element additions/removals are observed, so this script's own
    // attribute and style writes cannot cause a feedback loop.
    const observer = new MutationObserver(scheduleCheck);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', scheduleCheck);
    // Gmail changes views by changing the address fragment without reloading.
    window.addEventListener('hashchange', () => {
      if (paneOpen || (ui && !ui.pane.hidden)) applyLayout();
      scheduleCheck();
    });
    scheduleCheck();
  }

  start();
})();

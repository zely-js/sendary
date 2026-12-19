export interface OverlayOptions {
  title?: string;
  stack?: string;
  loading?: boolean;
}

interface ErrorEntry {
  title: string;
  message: string;
  stack?: string;
}

const MAX_ERRORS = 20;
const PROD_ERROR_MESSAGE =
  'An internal client error occurred. See the console for details.';

const OVERLAY_STYLES = `
:host {
  all: initial;
  position: fixed;
  bottom: 16px;
  left: 16px;
  z-index: 99999;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

.panel {
  pointer-events: auto;
  color: #ececef;
  background: #161618;
  border: 1px solid #2b2b30;
  border-radius: 10px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.36), 0 1px 3px rgba(0, 0, 0, 0.24);
  font-size: 13px;
  line-height: 1.45;
  opacity: 0;
  transform: translateY(6px);
  transition: opacity 150ms cubic-bezier(0.2, 0, 0, 1), transform 150ms cubic-bezier(0.2, 0, 0, 1);
  display: none;
  overflow: hidden;
  box-sizing: border-box;
}

.panel.visible {
  opacity: 1;
  transform: translateY(0);
}

/* Compact status pill */
.panel.mode-status {
  border-radius: 8px;
  max-width: min(360px, calc(100vw - 32px));
}

.status-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
}

.spinner {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(236, 236, 239, 0.22);
  border-top-color: #ececef;
  animation: sendary-spin 650ms linear infinite;
  box-sizing: border-box;
}

.spinner.hidden {
  display: none;
}

.status-text {
  margin: 0;
  font-size: 12.5px;
  font-weight: 500;
  color: #e4e4e7;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

/* Error card */
.panel.mode-error {
  width: min(520px, calc(100vw - 32px));
  border-color: rgba(229, 72, 77, 0.42);
}

.error-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px 8px 12px;
  background: #1c191a;
  border-bottom: 1px solid #2b2628;
}

.error-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.error-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #e5484d;
  flex-shrink: 0;
}

.error-title {
  font-size: 12px;
  font-weight: 600;
  color: #f4f4f5;
  letter-spacing: -0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.error-pager {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: 2px;
  padding: 1px 4px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid #2f2f35;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: #a1a1aa;
}

.error-pager.hidden {
  display: none;
}

.error-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: #a1a1aa;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  padding: 4px 7px;
  border-radius: 5px;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}

.btn:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #f4f4f5;
}

.btn:focus-visible {
  outline: 1.5px solid #71717a;
  outline-offset: 1px;
}

.btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.btn:disabled:hover {
  background: transparent;
  color: #a1a1aa;
}

.btn-icon {
  padding: 3px 6px;
  font-size: 14px;
  line-height: 1;
}

.btn-pager {
  padding: 2px 4px;
  font-size: 11px;
}

.error-body {
  padding: 11px 12px;
  max-height: 36vh;
  overflow: auto;
}

.error-message {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Courier New", monospace;
  font-size: 12.5px;
  line-height: 1.55;
  color: #fca5a5;
  white-space: pre-wrap;
  word-break: break-word;
}

.stack-section {
  border-top: 1px solid #242428;
  background: #101012;
}

.stack-section.hidden {
  display: none;
}

.stack-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border: none;
  background: transparent;
  color: #8e8e93;
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
  transition: color 120ms ease, background-color 120ms ease;
}

.stack-toggle:hover {
  color: #d4d4d8;
  background: rgba(255, 255, 255, 0.03);
}

.stack-trace {
  margin: 0;
  padding: 2px 12px 10px;
  max-height: 200px;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Courier New", monospace;
  font-size: 11.5px;
  line-height: 1.55;
  color: #a1a1aa;
  white-space: pre;
  tab-size: 2;
}

.stack-trace.collapsed {
  display: none;
}

.error-body::-webkit-scrollbar,
.stack-trace::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

.error-body::-webkit-scrollbar-thumb,
.stack-trace::-webkit-scrollbar-thumb {
  background: #333338;
  border-radius: 3px;
}

.error-body::-webkit-scrollbar-track,
.stack-trace::-webkit-scrollbar-track {
  background: transparent;
}

.hidden {
  display: none !important;
}

@keyframes sendary-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .panel {
    transition: none;
  }
  .spinner {
    animation-duration: 1.8s;
  }
}
`;

let hostEl: HTMLDivElement | null = null;
let panelEl: HTMLDivElement | null = null;

// Status elements
let statusRowEl: HTMLDivElement | null = null;
let spinnerEl: HTMLSpanElement | null = null;
let statusTextEl: HTMLPreElement | null = null;

// Error elements
let errorWrapEl: HTMLDivElement | null = null;
let errorTitleEl: HTMLSpanElement | null = null;
let pagerEl: HTMLDivElement | null = null;
let pagerPrevBtn: HTMLButtonElement | null = null;
let pagerCountEl: HTMLSpanElement | null = null;
let pagerNextBtn: HTMLButtonElement | null = null;
let copyBtn: HTMLButtonElement | null = null;
let reloadBtn: HTMLButtonElement | null = null;
let dismissBtn: HTMLButtonElement | null = null;
let errorMessageEl: HTMLPreElement | null = null;
let stackSectionEl: HTMLDivElement | null = null;
let stackToggleBtn: HTMLButtonElement | null = null;
let stackTraceEl: HTMLPreElement | null = null;

let isVisible = false;
let currentMode: 'status' | 'error' = 'status';
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;
let stackExpanded = true;
let keydownBound = false;

const errorQueue: ErrorEntry[] = [];
let activeErrorIndex = 0;

function isProd(): boolean {
  return Boolean((import.meta as any).env?.PROD);
}

function normalizeErrorInput(
  input: string | Error,
  options?: OverlayOptions,
): ErrorEntry {
  if (isProd()) {
    return {
      title: options?.title || 'Error',
      message: PROD_ERROR_MESSAGE,
    };
  }

  let title = options?.title || 'Error';
  let message: string;
  let stack = options?.stack;

  if (input instanceof Error) {
    if (!options?.title && input.name && input.name !== 'Error') {
      title = input.name;
    }
    message = input.message || String(input);
    stack = stack ?? input.stack;
  } else {
    message = String(input);
    if (message.startsWith('ERROR: ')) {
      message = message.slice(7);
    }
  }

  if (stack) {
    // Strip the redundant first line if it just repeats the error message.
    const lines = stack.split('\n');
    if (lines.length > 1 && lines[0].includes(message)) {
      stack = lines.slice(1).join('\n').trim();
    } else {
      stack = stack.trim();
    }
  }

  return {
    title,
    message,
    stack: stack || undefined,
  };
}

function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }
  return Promise.resolve(false);
}

function handleKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && isVisible && currentMode === 'error') {
    hide();
  }
}

function ensureOverlay(): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  if (hostEl && document.body.contains(hostEl)) return true;

  hostEl = document.createElement('div');
  hostEl.className = '__sendary_overlay';

  const root: ShadowRoot | HTMLDivElement =
    typeof hostEl.attachShadow === 'function'
      ? hostEl.attachShadow({ mode: 'open' })
      : hostEl;

  const styleEl = document.createElement('style');
  styleEl.textContent = OVERLAY_STYLES;
  root.appendChild(styleEl);

  panelEl = document.createElement('div');
  panelEl.className = 'panel mode-status';
  panelEl.setAttribute('role', 'status');
  panelEl.setAttribute('aria-live', 'polite');

  // Status view
  statusRowEl = document.createElement('div');
  statusRowEl.className = 'status-row';

  spinnerEl = document.createElement('span');
  spinnerEl.className = 'spinner';
  spinnerEl.setAttribute('aria-hidden', 'true');

  statusTextEl = document.createElement('pre');
  statusTextEl.className = 'status-text';

  statusRowEl.appendChild(spinnerEl);
  statusRowEl.appendChild(statusTextEl);
  panelEl.appendChild(statusRowEl);

  // Error view
  errorWrapEl = document.createElement('div');
  errorWrapEl.className = 'error-wrap hidden';

  const headerEl = document.createElement('div');
  headerEl.className = 'error-header';

  const titleGroupEl = document.createElement('div');
  titleGroupEl.className = 'error-title-group';

  const dotEl = document.createElement('span');
  dotEl.className = 'error-dot';
  dotEl.setAttribute('aria-hidden', 'true');

  errorTitleEl = document.createElement('span');
  errorTitleEl.className = 'error-title';
  errorTitleEl.textContent = 'Error';

  pagerEl = document.createElement('div');
  pagerEl.className = 'error-pager hidden';

  pagerPrevBtn = document.createElement('button');
  pagerPrevBtn.type = 'button';
  pagerPrevBtn.className = 'btn btn-pager';
  pagerPrevBtn.textContent = '‹';
  pagerPrevBtn.setAttribute('aria-label', 'Previous error');
  pagerPrevBtn.addEventListener('click', () => {
    if (activeErrorIndex > 0) {
      activeErrorIndex -= 1;
      renderActiveError();
    }
  });

  pagerCountEl = document.createElement('span');

  pagerNextBtn = document.createElement('button');
  pagerNextBtn.type = 'button';
  pagerNextBtn.className = 'btn btn-pager';
  pagerNextBtn.textContent = '›';
  pagerNextBtn.setAttribute('aria-label', 'Next error');
  pagerNextBtn.addEventListener('click', () => {
    if (activeErrorIndex < errorQueue.length - 1) {
      activeErrorIndex += 1;
      renderActiveError();
    }
  });

  pagerEl.appendChild(pagerPrevBtn);
  pagerEl.appendChild(pagerCountEl);
  pagerEl.appendChild(pagerNextBtn);

  titleGroupEl.appendChild(dotEl);
  titleGroupEl.appendChild(errorTitleEl);
  titleGroupEl.appendChild(pagerEl);

  const actionsEl = document.createElement('div');
  actionsEl.className = 'error-actions';

  copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn';
  copyBtn.textContent = 'Copy';
  copyBtn.setAttribute('aria-label', 'Copy error details');
  copyBtn.addEventListener('click', () => {
    const entry = errorQueue[activeErrorIndex];
    if (!entry) return;
    const payload = entry.stack
      ? `${entry.title}: ${entry.message}\n${entry.stack}`
      : `${entry.title}: ${entry.message}`;
    copyText(payload).then((ok) => {
      if (!copyBtn || !ok) return;
      copyBtn.textContent = 'Copied';
      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        if (copyBtn) copyBtn.textContent = 'Copy';
      }, 1500);
    });
  });

  reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'btn';
  reloadBtn.textContent = 'Reload';
  reloadBtn.setAttribute('aria-label', 'Reload page');
  reloadBtn.addEventListener('click', () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  });

  dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'btn btn-icon';
  dismissBtn.textContent = '×';
  dismissBtn.setAttribute('aria-label', 'Dismiss');
  dismissBtn.addEventListener('click', hide);

  actionsEl.appendChild(copyBtn);
  actionsEl.appendChild(reloadBtn);
  actionsEl.appendChild(dismissBtn);

  headerEl.appendChild(titleGroupEl);
  headerEl.appendChild(actionsEl);

  const bodyEl = document.createElement('div');
  bodyEl.className = 'error-body';

  errorMessageEl = document.createElement('pre');
  errorMessageEl.className = 'error-message';
  bodyEl.appendChild(errorMessageEl);

  stackSectionEl = document.createElement('div');
  stackSectionEl.className = 'stack-section hidden';

  stackToggleBtn = document.createElement('button');
  stackToggleBtn.type = 'button';
  stackToggleBtn.className = 'stack-toggle';
  stackToggleBtn.addEventListener('click', () => {
    stackExpanded = !stackExpanded;
    updateStackVisibility();
  });

  stackTraceEl = document.createElement('pre');
  stackTraceEl.className = 'stack-trace';

  stackSectionEl.appendChild(stackToggleBtn);
  stackSectionEl.appendChild(stackTraceEl);

  errorWrapEl.appendChild(headerEl);
  errorWrapEl.appendChild(bodyEl);
  errorWrapEl.appendChild(stackSectionEl);
  panelEl.appendChild(errorWrapEl);

  root.appendChild(panelEl);
  document.body.appendChild(hostEl);

  if (!keydownBound && typeof window !== 'undefined') {
    window.addEventListener('keydown', handleKeyDown);
    keydownBound = true;
  }

  return true;
}

function updateStackVisibility() {
  if (!stackToggleBtn || !stackTraceEl) return;
  stackToggleBtn.textContent = stackExpanded ? 'Hide stack' : 'Show stack';
  stackToggleBtn.setAttribute('aria-expanded', String(stackExpanded));
  stackTraceEl.classList.toggle('collapsed', !stackExpanded);
}

function renderActiveError() {
  const entry = errorQueue[activeErrorIndex];
  if (!entry) return;

  if (errorTitleEl) errorTitleEl.textContent = entry.title;
  if (errorMessageEl) errorMessageEl.textContent = entry.message;

  if (pagerEl && pagerCountEl && pagerPrevBtn && pagerNextBtn) {
    const multiple = errorQueue.length > 1;
    pagerEl.classList.toggle('hidden', !multiple);
    if (multiple) {
      pagerCountEl.textContent = `${activeErrorIndex + 1}/${errorQueue.length}`;
      pagerPrevBtn.disabled = activeErrorIndex === 0;
      pagerNextBtn.disabled = activeErrorIndex === errorQueue.length - 1;
    }
  }

  if (stackSectionEl && stackTraceEl) {
    if (entry.stack) {
      stackSectionEl.classList.remove('hidden');
      stackTraceEl.textContent = entry.stack;
      updateStackVisibility();
    } else {
      stackSectionEl.classList.add('hidden');
      stackTraceEl.textContent = '';
    }
  }

  if (copyBtn) {
    copyBtn.textContent = 'Copy';
  }
}

function revealPanel() {
  if (!panelEl) return;
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }

  isVisible = true;
  panelEl.style.display = 'block';

  const applyVisible = () => {
    if (!panelEl || !isVisible) return;
    panelEl.classList.add('visible');
  };

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(applyVisible);
  } else {
    applyVisible();
  }
}

function show(text: string | Error, error?: boolean, options?: OverlayOptions) {
  if (!ensureOverlay() || !panelEl) return;

  if (error === true) {
    currentMode = 'error';
    const entry = normalizeErrorInput(text, options);

    const existingIndex = errorQueue.findIndex(
      (item) => item.message === entry.message && item.stack === entry.stack,
    );
    if (existingIndex !== -1) {
      activeErrorIndex = existingIndex;
    } else {
      if (errorQueue.length >= MAX_ERRORS) {
        errorQueue.shift();
      }
      errorQueue.push(entry);
      activeErrorIndex = errorQueue.length - 1;
    }

    panelEl.classList.remove('mode-status');
    panelEl.classList.add('mode-error');
    panelEl.setAttribute('role', 'alert');
    panelEl.setAttribute('aria-live', 'assertive');

    statusRowEl?.classList.add('hidden');
    errorWrapEl?.classList.remove('hidden');

    renderActiveError();
    revealPanel();
    return;
  }

  // If an error is currently displayed, don't let background status updates clobber it.
  if (isVisible && currentMode === 'error') return;

  currentMode = 'status';
  panelEl.classList.remove('mode-error');
  panelEl.classList.add('mode-status');
  panelEl.setAttribute('role', 'status');
  panelEl.setAttribute('aria-live', 'polite');

  errorWrapEl?.classList.add('hidden');
  statusRowEl?.classList.remove('hidden');

  if (spinnerEl) {
    spinnerEl.classList.toggle('hidden', options?.loading === false);
  }

  if (statusTextEl) {
    statusTextEl.textContent = text instanceof Error ? text.message : String(text);
  }

  revealPanel();
}

function setText(text: string) {
  if (!ensureOverlay()) return;
  if (currentMode === 'error') {
    const entry = errorQueue[activeErrorIndex];
    if (entry) {
      entry.message = isProd() ? PROD_ERROR_MESSAGE : text;
      renderActiveError();
    }
    return;
  }
  if (statusTextEl) {
    statusTextEl.textContent = text;
  }
}

function clear() {
  errorQueue.length = 0;
  activeErrorIndex = 0;
}

function hide() {
  isVisible = false;
  if (currentMode === 'error') {
    clear();
  }
  if (!panelEl) return;

  panelEl.classList.remove('visible');

  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    hideTimer = null;
    if (!isVisible && panelEl) {
      panelEl.style.display = 'none';
    }
  }, 160);
}

export { show, setText, hide, clear };

if (typeof window !== 'undefined') {
  window.__overlay__ = {
    show,
    setText,
    hide,
    clear,
  };
}

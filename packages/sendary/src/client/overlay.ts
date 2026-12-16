let overlayEl: HTMLDivElement | null = null;
let textEl: HTMLPreElement | null = null;
let dismissBtn: HTMLButtonElement | null = null;

function ensureOverlay(style: string = '') {
  if (!overlayEl) {
    overlayEl = document.createElement('div');
    overlayEl.className = '__sendary_overlay';
    overlayEl.style.cssText = `
      min-width: 120px;
      position: fixed;
      bottom: 16px;
      left: 16px;
      z-index: 99999;
      font-family: Consolas, "Courier New", monospace;
      background: rgba(0,0,0,0.85);
      color: #fff;
      padding: 10px 14px;
      border-radius: 10px;
      box-shadow: rgba(0, 0, 0, 0.16) 0px 4px 12px;
      font-size: 13px;
      line-height: 1.4;
      max-width: min(560px, calc(100vw - 32px));
      max-height: 40vh;
      overflow: auto;
      backdrop-filter: blur(4px);
      transition: opacity 300ms ease, transform 300ms ease;
      opacity: 0;
      transform: translateY(-6px) scale(0.98);
      display: none;
      ${style}
    `;

    textEl = document.createElement('pre');
    textEl.style.cssText =
      'margin: 0; white-space: pre-wrap; word-break: break-word; font: inherit;';
    overlayEl.appendChild(textEl);

    dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.textContent = '×';
    dismissBtn.setAttribute('aria-label', 'Dismiss');
    dismissBtn.style.cssText =
      'position: absolute; top: 6px; right: 8px; background: transparent; border: none; color: inherit; font-size: 16px; cursor: pointer; display: none;';
    dismissBtn.addEventListener('click', hide);
    overlayEl.appendChild(dismissBtn);

    document.body.appendChild(overlayEl);

    overlayEl.addEventListener('transitionend', () => {
      if (overlayEl && overlayEl.style.opacity === '0') {
        overlayEl.style.display = 'none';
      }
    });
  }
}

function show(text: string, error?: boolean) {
  ensureOverlay(error === true ? 'color: #ff6b6b; padding-right: 30px;' : '');
  if (error === true && import.meta.env.PROD)
    text = 'An internal client error occurred. See the console for details.';
  if (overlayEl) {
    overlayEl.style.color = error === true ? '#ff6b6b' : '#fff';
  }
  if (dismissBtn) {
    dismissBtn.style.display = error === true ? 'block' : 'none';
  }
  if (text && textEl) textEl.textContent = text;
  if (overlayEl) {
    overlayEl.style.display = 'block';
    requestAnimationFrame(() => {
      if (!overlayEl) return;
      overlayEl.style.opacity = '1';
      overlayEl.style.transform = 'translateY(0) scale(1)';
    });
  }
}

function setText(text: string) {
  ensureOverlay();
  if (textEl) textEl.textContent = text;
}

function hide() {
  if (!overlayEl) return;
  overlayEl.style.opacity = '0';
  overlayEl.style.transform = 'translateY(-6px) scale(0.98)';
}

export { show, setText, hide };

if (typeof window !== 'undefined') {
  window.__overlay__ = {
    show,
    setText,
    hide,
  };
}

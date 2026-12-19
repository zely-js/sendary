import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeClassList {
  private set = new Set<string>();

  add(...tokens: string[]) {
    for (const token of tokens) this.set.add(token);
  }

  remove(...tokens: string[]) {
    for (const token of tokens) this.set.delete(token);
  }

  toggle(token: string, force?: boolean) {
    if (force === undefined) {
      if (this.set.has(token)) {
        this.set.delete(token);
        return false;
      }
      this.set.add(token);
      return true;
    }
    if (force) this.set.add(token);
    else this.set.delete(token);
    return force;
  }

  contains(token: string) {
    return this.set.has(token);
  }

  setFromString(value: string) {
    this.set = new Set(value.split(/\s+/).filter(Boolean));
  }

  toString() {
    return Array.from(this.set).join(' ');
  }
}

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  style: Record<string, string> = {};
  textContent = '';
  disabled = false;
  type = '';
  classList = new FakeClassList();
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(event?: any) => void>>();
  shadowRoot: FakeElement | null = null;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get className() {
    return this.classList.toString();
  }

  set className(value: string) {
    this.classList.setFromString(value);
  }

  attachShadow() {
    this.shadowRoot = new FakeElement('shadow-root');
    return this.shadowRoot;
  }

  appendChild(child: FakeElement) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  contains(target: FakeElement | null): boolean {
    if (!target) return false;
    if (target === this) return true;
    return this.children.some((child) => child.contains(target));
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, handler: (event?: any) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  click() {
    if (this.disabled) return;
    for (const handler of this.listeners.get('click') ?? []) {
      handler({ target: this });
    }
  }

  queryByClass(cls: string): FakeElement | null {
    if (this.classList.contains(cls)) return this;
    for (const child of this.children) {
      const found = child.queryByClass(cls);
      if (found) return found;
    }
    return null;
  }

  queryByAriaLabel(label: string): FakeElement | null {
    if (this.getAttribute('aria-label') === label) return this;
    for (const child of this.children) {
      const found = child.queryByAriaLabel(label);
      if (found) return found;
    }
    return null;
  }
}

describe('client overlay', () => {
  let body: FakeElement;
  let windowListeners: Map<string, Array<(event?: any) => void>>;
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();

    body = new FakeElement('body');
    windowListeners = new Map();
    writeTextMock = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal('document', {
      body,
      createElement: (tag: string) => new FakeElement(tag),
    });

    vi.stubGlobal('window', {
      addEventListener: (type: string, handler: (event?: any) => void) => {
        const list = windowListeners.get(type) ?? [];
        list.push(handler);
        windowListeners.set(type, list);
      },
      location: { reload: vi.fn() },
    });

    vi.stubGlobal('navigator', {
      clipboard: { writeText: writeTextMock },
    });

    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      cb();
      return 1;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function getShadowRoot(): FakeElement {
    const host = body.children[0];
    expect(host).toBeDefined();
    expect(host.className).toBe('__sendary_overlay');
    expect(host.shadowRoot).not.toBeNull();
    return host.shadowRoot!;
  }

  it('shows a compact status pill with spinner and updates text via setText', async () => {
    const overlay = await import('../overlay');

    overlay.show('Compiling');
    const root = getShadowRoot();
    const panel = root.queryByClass('panel')!;
    const statusText = root.queryByClass('status-text')!;
    const spinner = root.queryByClass('spinner')!;

    expect(panel.classList.contains('mode-status')).toBe(true);
    expect(panel.classList.contains('visible')).toBe(true);
    expect(spinner.classList.contains('hidden')).toBe(false);
    expect(statusText.textContent).toBe('Compiling');

    overlay.setText('Bundling');
    expect(statusText.textContent).toBe('Bundling');

    overlay.show('Ready', false, { loading: false });
    expect(spinner.classList.contains('hidden')).toBe(true);
  });

  it('renders Error instances with title, message, and collapsible stack trace', async () => {
    const overlay = await import('../overlay');
    const err = new TypeError('Cannot read properties of undefined');
    err.stack =
      'TypeError: Cannot read properties of undefined\n    at Page (pages/index.tsx:10:5)';

    overlay.show(err, true);
    const root = getShadowRoot();
    const panel = root.queryByClass('panel')!;
    const title = root.queryByClass('error-title')!;
    const message = root.queryByClass('error-message')!;
    const stackSection = root.queryByClass('stack-section')!;
    const stackToggle = root.queryByClass('stack-toggle')!;
    const stackTrace = root.queryByClass('stack-trace')!;

    expect(panel.classList.contains('mode-error')).toBe(true);
    expect(panel.getAttribute('role')).toBe('alert');
    expect(title.textContent).toBe('TypeError');
    expect(message.textContent).toBe('Cannot read properties of undefined');
    expect(stackSection.classList.contains('hidden')).toBe(false);
    expect(stackTrace.textContent).toBe('at Page (pages/index.tsx:10:5)');
    expect(stackTrace.classList.contains('collapsed')).toBe(false);

    stackToggle.click();
    expect(stackTrace.classList.contains('collapsed')).toBe(true);
    expect(stackToggle.textContent).toBe('Show stack');
  });

  it('queues distinct errors with prev/next navigation and deduplicates repeats', async () => {
    const overlay = await import('../overlay');

    overlay.show('ERROR: First failure', true);
    overlay.show('ERROR: Second failure', true);
    overlay.show('ERROR: Second failure', true);

    const root = getShadowRoot();
    const pager = root.queryByClass('error-pager')!;
    const message = root.queryByClass('error-message')!;
    const prevBtn = root.queryByAriaLabel('Previous error')!;
    const nextBtn = root.queryByAriaLabel('Next error')!;

    expect(pager.classList.contains('hidden')).toBe(false);
    expect(message.textContent).toBe('Second failure');
    expect(nextBtn.disabled).toBe(true);
    expect(prevBtn.disabled).toBe(false);

    prevBtn.click();
    expect(message.textContent).toBe('First failure');
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);
  });

  it('copies error details to clipboard and dismisses on Escape', async () => {
    const overlay = await import('../overlay');

    overlay.show('Boom', true, { title: 'Server Error', stack: 'at server.ts:1:1' });
    const root = getShadowRoot();
    const panel = root.queryByClass('panel')!;
    const copyBtn = root.queryByAriaLabel('Copy error details')!;

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(writeTextMock).toHaveBeenCalledWith('Server Error: Boom\nat server.ts:1:1');
    expect(copyBtn.textContent).toBe('Copied');

    vi.advanceTimersByTime(1500);
    expect(copyBtn.textContent).toBe('Copy');

    // Background status should not override an active error overlay.
    overlay.show('Compiling');
    expect(panel.classList.contains('mode-error')).toBe(true);

    // Pressing Escape dismisses the error overlay.
    for (const listener of windowListeners.get('keydown') ?? []) {
      listener({ key: 'Escape' });
    }
    expect(panel.classList.contains('visible')).toBe(false);

    vi.advanceTimersByTime(160);
    expect(panel.style.display).toBe('none');
  });
});

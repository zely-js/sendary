import React, { Children, Fragment, ReactElement, ReactNode, useEffect } from 'react';

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const ATTR_NAME_MAP: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  httpEquiv: 'http-equiv',
  charSet: 'charset',
  crossOrigin: 'crossorigin',
  referrerPolicy: 'referrerpolicy',
  fetchPriority: 'fetchpriority',
  noModule: 'nomodule',
};

function normalizeAttrName(name: string): string {
  return ATTR_NAME_MAP[name] ?? name;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function flattenElements(children: ReactNode): ReactElement[] {
  const result: ReactElement[] = [];

  Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === Fragment) {
      result.push(...flattenElements((child.props as any)?.children));
    } else if (typeof child.type === 'string') {
      result.push(child);
    }
  });

  return result;
}

function getHeadDedupKey(el: ReactElement): string | null {
  const tag = String(el.type).toLowerCase();
  const props = (el.props || {}) as Record<string, any>;

  if (el.key !== null && el.key !== undefined && !String(el.key).startsWith('.')) {
    return `key:${String(el.key)}`;
  }

  if (tag === 'title') return 'title';
  if (tag === 'base') return 'base';

  if (tag === 'meta') {
    if (props.charSet || props.charset) return 'meta:charset';
    if (props.name) return `meta:name:${String(props.name).toLowerCase()}`;
    if (props.property) return `meta:property:${String(props.property).toLowerCase()}`;
    if (props.httpEquiv || props['http-equiv']) {
      return `meta:http-equiv:${String(props.httpEquiv || props['http-equiv']).toLowerCase()}`;
    }
  }

  if (tag === 'link') {
    if (props.rel === 'canonical') return 'link:canonical';
  }

  return null;
}

function extractTextContent(children: ReactNode): string {
  if (children === null || children === undefined || typeof children === 'boolean') {
    return '';
  }
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(extractTextContent).join('');
  }
  return '';
}

function serializeHeadElement(el: ReactElement): string {
  const tag = String(el.type);
  const props = (el.props || {}) as Record<string, any>;
  const dedupKey = getHeadDedupKey(el);

  const attrs: string[] = ['data-ssr-head=""'];
  if (dedupKey) {
    attrs.push(`data-sendary-head-key="${escapeAttr(dedupKey)}"`);
  }

  for (const [rawKey, value] of Object.entries(props)) {
    if (
      rawKey === 'children' ||
      rawKey === 'dangerouslySetInnerHTML' ||
      rawKey === 'key' ||
      rawKey === 'ref' ||
      value === undefined ||
      value === null ||
      value === false
    ) {
      continue;
    }

    const attrName = normalizeAttrName(rawKey);
    if (value === true) {
      attrs.push(attrName);
    } else {
      attrs.push(`${attrName}="${escapeAttr(String(value))}"`);
    }
  }

  const openTag = `<${tag} ${attrs.join(' ')}>`;
  if (VOID_ELEMENTS.has(tag.toLowerCase())) {
    return openTag;
  }

  const rawHtml = props.dangerouslySetInnerHTML?.__html;
  const inner =
    rawHtml !== undefined
      ? String(rawHtml)
      : tag.toLowerCase() === 'script' || tag.toLowerCase() === 'style'
        ? extractTextContent(props.children)
        : escapeHtml(extractTextContent(props.children));

  return `${openTag}${inner}</${tag}>`;
}

function createDomNodeFromElement(el: ReactElement): HTMLElement {
  const tag = String(el.type);
  const props = (el.props || {}) as Record<string, any>;
  const dedupKey = getHeadDedupKey(el);
  const domEl = document.createElement(tag);

  domEl.setAttribute('data-sendary-head', '');
  if (dedupKey) {
    domEl.setAttribute('data-sendary-head-key', dedupKey);
  }

  for (const [rawKey, value] of Object.entries(props)) {
    if (
      rawKey === 'children' ||
      rawKey === 'dangerouslySetInnerHTML' ||
      rawKey === 'key' ||
      rawKey === 'ref' ||
      value === undefined ||
      value === null ||
      value === false
    ) {
      continue;
    }

    const attrName = normalizeAttrName(rawKey);
    if (value === true) {
      domEl.setAttribute(attrName, '');
    } else {
      domEl.setAttribute(attrName, String(value));
    }
  }

  if (!VOID_ELEMENTS.has(tag.toLowerCase())) {
    if (props.dangerouslySetInnerHTML?.__html !== undefined) {
      domEl.innerHTML = String(props.dangerouslySetInnerHTML.__html);
    } else {
      const text = extractTextContent(props.children);
      if (text) domEl.textContent = text;
    }
  }

  return domEl;
}

/**
 * Adds elements to the document head during SSR and updates them on the client
 * without bundling `react-dom/server` into browser builds.
 * https://sendary.vercel.app/docs/head
 */
export function Head({ children }: { children: ReactElement | ReactElement[] }) {
  if (typeof window === 'undefined') {
    const ssrData =
      (globalThis as any).__SENDARY_GET_SSR_CONTEXT__?.() ??
      (globalThis as any).__SENDARY_SSR_DATA__;
    if (!ssrData) return null;

    const elements = flattenElements(children);
    const html = elements.map(serializeHeadElement).join('');

    if (html) {
      ssrData.head.push({
        type: 'html',
        data: html,
      });
    }

    return null;
  }

  const elements = flattenElements(children);
  const headSignature = elements.map(serializeHeadElement).join('');

  useEffect(() => {
    const addedNodes: HTMLElement[] = [];

    for (const el of elements) {
      const dedupKey = getHeadDedupKey(el);

      if (dedupKey) {
        const escapeSelector = (val: string) =>
          typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(val)
            : val.replace(/"/g, '\\"');

        document.head
          .querySelectorAll(`[data-sendary-head-key="${escapeSelector(dedupKey)}"]`)
          .forEach((existing) => existing.parentNode?.removeChild(existing));

        if (dedupKey === 'title') {
          document.head
            .querySelectorAll('title')
            .forEach((existing) => existing.parentNode?.removeChild(existing));
        } else if (dedupKey === 'base') {
          document.head
            .querySelectorAll('base')
            .forEach((existing) => existing.parentNode?.removeChild(existing));
        } else if (dedupKey === 'link:canonical') {
          document.head
            .querySelectorAll('link[rel="canonical"]')
            .forEach((existing) => existing.parentNode?.removeChild(existing));
        } else if (dedupKey.startsWith('meta:name:')) {
          const name = dedupKey.slice('meta:name:'.length);
          document.head
            .querySelectorAll(`meta[name="${escapeSelector(name)}" i]`)
            .forEach((existing) => existing.parentNode?.removeChild(existing));
        } else if (dedupKey.startsWith('meta:property:')) {
          const prop = dedupKey.slice('meta:property:'.length);
          document.head
            .querySelectorAll(`meta[property="${escapeSelector(prop)}" i]`)
            .forEach((existing) => existing.parentNode?.removeChild(existing));
        }
      }

      const node = createDomNodeFromElement(el);
      document.head.appendChild(node);
      addedNodes.push(node);
    }

    return () => {
      for (const node of addedNodes) {
        if (document.head.contains(node)) {
          document.head.removeChild(node);
        }
      }
    };
  }, [headSignature]);

  return null;
}

export default Head;

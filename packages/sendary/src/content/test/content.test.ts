import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  defineCollection,
  getCollection,
  getEntry,
  parseFrontmatter,
  renderMarkdownToHtml,
} from '../index';

describe('sendary/content collections (FEAT-09)', () => {
  let tempDir: string;

  afterEach(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('parses YAML frontmatter and renders Markdown to HTML', () => {
    const raw = `---
title: "Hello Sendary"
draft: false
order: 2
tags:
  - ssg
  - react
---

# Welcome

This is **bold** and \`inline\`.

\`\`\`ts
const x = 1;
\`\`\`
`;

    const { data, body } = parseFrontmatter(raw);
    expect(data).toEqual({
      title: 'Hello Sendary',
      draft: false,
      order: 2,
      tags: ['ssg', 'react'],
    });

    const html = renderMarkdownToHtml(body);
    expect(html).toContain('<h1>Welcome</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<code>inline</code>');
    expect(html).toContain('<pre><code class="language-ts">const x = 1;</code></pre>');
  });

  it('loads, validates, filters, and sorts content collections and single entries', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'sendary-content-'));
    const blogDir = join(tempDir, 'content', 'blog');
    await mkdir(join(blogDir, 'guides'), { recursive: true });

    await writeFile(
      join(blogDir, 'first.md'),
      `---
title: First Post
published: true
order: 2
---
Hello from first post.
`,
    );
    await writeFile(
      join(blogDir, 'guides', 'intro.mdx'),
      `---
title: Guide Intro
published: true
order: 1
---
Guide content.
`,
    );
    await writeFile(
      join(blogDir, 'draft.md'),
      `---
title: Secret Draft
published: false
order: 3
---
Draft body.
`,
    );

    const blog = defineCollection({
      name: 'blog',
      schema: (raw) => ({
        title: String(raw.title),
        published: Boolean(raw.published),
        order: Number(raw.order),
      }),
    });

    const published = getCollection(blog, {
      cwd: tempDir,
      filter: (entry) => entry.data.published,
      sort: (a, b) => a.data.order - b.data.order,
    });

    expect(published.map((e) => e.slug)).toEqual(['guides/intro', 'first']);
    expect(published[0].data.title).toBe('Guide Intro');
    expect(published[0].html).toContain('<p>Guide content.</p>');

    const entry = getEntry(blog, 'guides/intro', { cwd: tempDir });
    expect(entry?.data.title).toBe('Guide Intro');
    expect(getEntry(blog, 'missing', { cwd: tempDir })).toBeNull();
  });

  it('handles empty frontmatter, inline code asterisks, unclosed code fences, and unsafe URLs', () => {
    const emptyFm = parseFrontmatter('---\n---\n\nHello');
    expect(emptyFm.data).toEqual({});
    expect(emptyFm.body).toBe('Hello');

    const md = [
      'Inline `*keep*` and **bold**.',
      '',
      'Click [bad](javascript:alert(1)) or [ok](https://example.com).',
      '',
      '```js',
      'const a = 1;',
    ].join('\n');

    const html = renderMarkdownToHtml(md);
    expect(html).toContain('<code>*keep*</code>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<a href="#">bad</a>');
    expect(html).toContain('<a href="https://example.com">ok</a>');
    expect(html).toContain('<pre><code class="language-js">const a = 1;</code></pre>');
  });
});

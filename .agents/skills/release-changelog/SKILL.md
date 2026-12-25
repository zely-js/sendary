---
name: release-changelog
description: >-
  Adds a new changelog entry summarizing changes since the previous release tag
  to the sibling sendary-docs repository whenever a Sendary release is created.
  Use after running scripts/release.mjs, creating a v* release tag, or when the
  user asks to update the docs changelog for a release.
---

# Release Changelog

When a Sendary release is published or tagged, add a changelog entry covering all
changes since the previous release tag to the sibling `sendary-docs` repository
(`../sendary-docs`).

## Steps

1. **Determine the release version and commit range**
   - List recent release tags in `sendary`:
     `git tag --sort=-v:refname`
   - Identify the newly released tag (`<new-tag>`, e.g. `v2.0.0` or `v2.0.0-beta.6`)
     and the immediately preceding release tag (`<prev-tag>`).
   - Inspect all commits between them:
     `git log <prev-tag>..<new-tag> --pretty=format:"%H %h %s"`
   - Ignore release-bump commits (`chore(release): ...`) and inspect diffs for
     any ambiguous commit messages so every entry is accurate.

2. **Compute the changelog slug and file path**
   - Determine the major version directory `v<major>` from `<new-tag>` (e.g. `v2.0.0-beta.6` → `v2`, `v1.2.0` → `v1`).
   - Strip the leading `v` from `<new-tag>` and replace `.` with `-` to form
     `<slug>` (for example, `v2.0.0` → `2-0-0`, `v2.0.0-beta.6` → `2-0-0-beta-6`).
   - Create `../sendary-docs/changelog/v<major>/<slug>.mdx`.

3. **Author the changelog entry (`<slug>.mdx`)**
   - Write in clear, **very concise** English: keep every bullet to a single short sentence (no bold lead-in labels, no multi-sentence explanations, and no nested sub-bullets).
   - Do **not** start with an `# H1` heading — `sendary-docs` renders
     `<h1>vX.Y.Z</h1>` automatically from `config.ts`.
   - Group user-facing changes under `##` sections as applicable (omit empty
     sections):
     - `## Breaking Changes`
     - `## New Features`
     - `## Bug Fixes`
     - `## Changed`
   - End each bullet with a commit link when helpful:
     `([<short-hash>](https://github.com/zely-js/sendary/commit/<full-hash>))`
   - For major features that have documentation pages in `../sendary-docs/docs/`
     (verify the slug in `../sendary-docs/config.ts`), add a `<Box>` callout
     linking to them for details—e.g.
     `<Box>See [Static SPA Mode](/docs/spa) for details.</Box>` (and if a
     dedicated release blog post exists, link it in `<Box>` too).

4. **Register the entry in `../sendary-docs/config.ts`**
   - Locate the `{ title: "changelog", ... }` section and the matching `"v<major>"`
     category (creating it at the top of the version categories if it is a new
     major version).
   - Prepend `{ "<slug>": "v<version>" }` to the **beginning** of `posts` so the
     latest release appears first:
     ```ts
     {
       name: "v2",
       posts: [
         { "2-0-0": "v2.0.0" },
         { "2-0-0-beta-6": "v2.0.0-beta.6" },
       ],
     },
     {
       name: "v1",
       posts: [
         { "1-1-0": "v1.1.0" },
         { "1-0-0": "v1.0.0" },
       ],
     }
     ```

5. **Verify**
   - Confirm `../sendary-docs/changelog/v<major>/<slug>.mdx` exists and its
     filename matches the `<slug>` key under `"v<major>"` in `../sendary-docs/config.ts`.
   - Run `yarn build` in `../sendary-docs` to verify the MDX compiles and the
     changelog page generates cleanly.
   - Stage only the changelog files when committing in `../sendary-docs` if
     unrelated working-tree changes are present.

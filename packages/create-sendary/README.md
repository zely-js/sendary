# create-sendary

Scaffold a new [Sendary](https://sendary.vercel.app) app.

```bash
yarn create sendary my-app
```

You can also run it with npm or pnpm:

```bash
npm create sendary@latest my-app
pnpm create sendary my-app
```

The app is created in `sendary-app` when no directory is provided.

## Hybrid SSG + SSR template

Pass `--template ssr` (or `--ssr`) to scaffold a hybrid SSG + SSR app:

```bash
yarn create sendary my-app --template ssr
yarn create sendary my-app --ssr
```

## Documentation template (`@sendary/docs`)

Pass `--template docs` (or `--docs`) to scaffold a zero-config documentation site powered by `@sendary/docs`:

```bash
yarn create sendary my-docs --template docs
yarn create sendary my-docs --docs
```

## Options

- `--template, -t <ssg|ssr|docs>`: template to use (`ssg` by default).
- `--ssr`: shorthand for `--template ssr`.
- `--docs`: shorthand for `--template docs`.
- `--force`: write the template into a non-empty directory.

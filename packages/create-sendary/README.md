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

## Options

- `--template, -t <ssg|ssr>`: template to use (`ssg` by default).
- `--ssr`: shorthand for `--template ssr`.
- `--force`: write the template into a non-empty directory.

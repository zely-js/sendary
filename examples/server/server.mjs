import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { createServer as createViteServer } from 'vite';
import { createNodeAdapter, createRequestHandler } from 'sendary/server';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = join(__dirname, 'dist');

// Load .tsx pages via Vite's SSR module loader
const vite = await createViteServer({
  root: __dirname,
  configFile: false,
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  plugins: [react()],
});

const layoutMod = await vite.ssrLoadModule('/pages/_layout.tsx');
const userMod = await vite.ssrLoadModule('/pages/users/[id].tsx');

const template = existsSync(join(distDir, 'index.html'))
  ? readFileSync(join(distDir, 'index.html'), 'utf-8')
      .replace(/<script id="__SENDARY_DATA__"[^>]*>[\s\S]*?<\/script>/, '')
      .replace(/<div id="_app">[\s\S]*?<\/div>/, '<div id="_app"></div>')
  : readFileSync(join(__dirname, 'index.html'), 'utf-8').replace(
      '%body%',
      '<div id="_app"></div>',
    );

const handler = createRequestHandler({
  template,
  DefaultLayoutComponent: layoutMod.default,
  routes: [
    {
      manifest: {
        path: '/users/[id].tsx',
        originalPath: '/users/[id].tsx',
        regexp: /^\/users\/([^/]+)\/?$/,
        params: ['id'],
        buildPath: '',
        buildServerPath: '',
      },
      component: userMod.default,
      layouts: [layoutMod.default],
      getServerSideProps: userMod.getServerSideProps,
    },
  ],
});

const ssrListener = createNodeAdapter(handler);
const port = Number(process.env.PORT || 3000);

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname;

  // Serve pre-rendered static files from dist/ when available
  const candidate =
    pathname === '/' ? join(distDir, 'index.html') : join(distDir, pathname);

  if (existsSync(candidate) && statSync(candidate).isFile()) {
    if (candidate.endsWith('.html')) {
      res.setHeader('content-type', 'text/html; charset=utf-8');
    } else if (candidate.endsWith('.js')) {
      res.setHeader('content-type', 'application/javascript; charset=utf-8');
    } else if (candidate.endsWith('.css')) {
      res.setHeader('content-type', 'text/css; charset=utf-8');
    }
    createReadStream(candidate).pipe(res);
    return;
  }

  ssrListener(req, res);
});

server.listen(port, () => {
  console.log(`sendary/server TSX example listening on http://localhost:${port}`);
});

process.on('SIGINT', async () => {
  server.close();
  await vite.close();
  process.exit(0);
});

import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createNodeAdapter } from 'sendary/server';
import { handler } from './dist/server/entry.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);

const server = http.createServer(
  createNodeAdapter(handler, {
    staticDir: join(__dirname, 'dist'),
  }),
);

server.listen(port, () => {
  console.log(`Sendary hybrid server listening on http://localhost:${port}`);
});

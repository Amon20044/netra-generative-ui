// Use the same Three.js release as the iframe import map without CDN availability affecting geometry tests.
import { createRequire } from 'node:module';
import { dirname, resolve, sep } from 'node:path';
import { THREE_VERSION } from '../../dist/three/index.js';
const require = createRequire(import.meta.url);
export async function localThree(page) {
  if (process.env.NETRA_TEST_CDN === "1") return;
  const root = resolve(dirname(require.resolve('three')), '..');
  const prefix = 'https://cdn.jsdelivr.net/npm/three@' + THREE_VERSION + '/';
  await page.route(prefix + '**', async route => {
    const path = resolve(root, new URL(route.request().url()).pathname.slice(new URL(prefix).pathname.length));
    if (!path.startsWith(root + sep) || !path.endsWith('.js')) return route.abort();
    await route.fulfill({ path, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
}

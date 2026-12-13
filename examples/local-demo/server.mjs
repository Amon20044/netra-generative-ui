import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { renderUi, UIKIT_CSS, UIKIT_RUNTIME } from 'netra-engine/ui';

const index = await readFile(new URL('./index.html', import.meta.url), 'utf8');
const port = Number(process.env.PORT || 4173);

createServer(async (request, response) => {
  if (request.method === 'GET' && request.url === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(index);
    return;
  }
  if (request.method === 'POST' && request.url === '/render') {
    try {
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 100_000) throw new Error('The example accepts up to 100 KB of JSON.');
      }
      const spec = JSON.parse(body);
      const markup = renderUi(spec);
      if (!markup) throw new Error('Choose a supported component and provide its required fields.');
      const page = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html{color-scheme:light dark;font:15px system-ui}body{margin:0;padding:18px}${UIKIT_CSS}</style></head><body>${markup}<script>${UIKIT_RUNTIME}</script></body></html>`;
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(page);
    } catch (error) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(error instanceof Error ? error.message : 'Could not render this component.');
    }
    return;
  }
  response.writeHead(404).end();
}).listen(port, '127.0.0.1', () => console.log(`Netra example running at http://127.0.0.1:${port}`));

// Loaded into the test server with NODE_OPTIONS (see the Playwright configs):
// our API routes read these three sites from the server, where page.route can't
// reach. They get saved copies instead, and any other site is an error.
const { readFileSync } = require('node:fs');
const path = require('node:path');

const fixture = (name) => readFileSync(path.join(__dirname, '../src/lib/__tests__/fixtures', name), 'utf8');
const SITES = {
  'www.cambioschaco.com.py': 'chaco-2026-10-12.html',
  'www.maxicambios.com.py': 'maxi-2026-10-12.html',
  'dolarapi.com': 'dolarapi-2026-10-15.json',
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const { hostname } = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  if (SITES[hostname]) return new Response(fixture(SITES[hostname]));
  if (['localhost', '127.0.0.1', '[::1]'].includes(hostname)) return realFetch(input, init);
  throw new Error(`Tests don't use the internet: add ${hostname} to e2e/mock-upstream.cjs`);
};

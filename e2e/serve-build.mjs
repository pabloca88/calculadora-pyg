// Web server of playwright.build.config.ts: builds the app and serves it like
// production, with the rates' sites mocked. The build rewrites PWA files that
// are tracked in public/; they are put back as they were when the tests end.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const generated = () => readdirSync('public').filter((f) => /^(sw|fallback-.+|workbox-.+)\.js$/.test(f)).map((f) => `public/${f}`);
const before = new Map(generated().map((f) => [f, readFileSync(f)]));
const finish = (code) => {
  for (const f of generated()) if (!before.has(f)) rmSync(f);
  for (const [f, content] of before) writeFileSync(f, content);
  process.exit(code);
};

let app;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { app?.kill(); finish(0); });

const next = 'node_modules/next/dist/bin/next';
const build = spawnSync(process.execPath, [next, 'build'], { stdio: 'inherit' });
if (build.status !== 0) finish(1);

app = spawn(process.execPath, ['--require', './e2e/mock-upstream.cjs', next, 'start', '-p', process.argv[2]], { stdio: 'inherit' });
app.on('exit', () => finish(1));

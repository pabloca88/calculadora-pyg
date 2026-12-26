// Runs before `test:predeploy` and `deploy`: the checks must use the same Node
// as Vercel (.nvmrc), and a deploy needs the global vercel CLI. Fails at once,
// with the command that fixes it, instead of after the tests.
import { accessSync, constants, readFileSync } from 'node:fs';
import path from 'node:path';

const stop = (message) => {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
};

const wanted = readFileSync(new URL('../.nvmrc', import.meta.url), 'utf8').trim();
const current = process.versions.node;
if (current.split('.')[0] !== wanted) {
  stop(`This needs Node ${wanted}, the version Vercel uses, and this is Node ${current}. Run: nvm install ${wanted}`);
}

if (process.argv.includes('--deploy')) {
  const found = process.env.PATH.split(path.delimiter).some((dir) => {
    try {
      accessSync(path.join(dir, 'vercel'), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  if (!found) {
    stop('The global vercel CLI is not installed for this Node version. See "Deploys" in CLAUDE.md.');
  }
}

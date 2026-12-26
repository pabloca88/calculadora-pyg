// `npm run phone`: serves the production build over HTTPS on the local Wi-Fi, so
// an iPhone can try it offline (iOS only runs service workers on trusted HTTPS).
//
// It makes a throwaway certificate for this Mac only, valid 30 days. The key of
// the authority that signs it is deleted at once, so the certificate the phone
// trusts can never sign anything else. Nothing leaves the local network.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'node_modules/.cache/phone-test'); // gitignored
const APP_PORT = 3100;
const HTTPS_PORT = 3443;
const CERT_PORT = 3180;
const DAYS = 30;
process.chdir(ROOT);

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const file = (name) => path.join(DIR, name);

const HOST = `${run('scutil', ['--get', 'LocalHostName'])}.local`;
const IP = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;

function ensureCertificate() {
  const fresh = existsSync(file('server.crt')) &&
    readFileSync(file('host'), 'utf8') === HOST &&
    Date.now() - statSync(file('server.crt')).mtimeMs < (DAYS - 1) * 24 * 60 * 60 * 1000;
  if (fresh) return;
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const openssl = (...args) => run('/usr/bin/openssl', args);
  writeFileSync(file('ca.cnf'),
    '[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=CalPyg phone test\n' +
    '[ext]\nbasicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign\nsubjectKeyIdentifier=hash\n');
  writeFileSync(file('server.ext'),
    `subjectAltName=DNS:${HOST}\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n`);
  try {
    openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', file('ca.key'));
    openssl('req', '-x509', '-new', '-sha256', '-key', file('ca.key'), '-days', String(DAYS), '-config', file('ca.cnf'), '-out', file('ca.crt'));
    openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', file('server.key'));
    openssl('req', '-new', '-sha256', '-key', file('server.key'), '-subj', `/CN=${HOST}`, '-out', file('server.csr'));
    openssl('x509', '-req', '-sha256', '-in', file('server.csr'), '-CA', file('ca.crt'), '-CAkey', file('ca.key'),
      '-set_serial', String(Date.now()), '-days', String(DAYS), '-extfile', file('server.ext'), '-out', file('server.crt'));
  } finally {
    rmSync(file('ca.key'), { force: true });
  }
  writeFileSync(file('host'), HOST);
}

/** The build rewrites these tracked files: put them back as they were. */
function restoreGeneratedFiles() {
  const generated = ['public/sw.js', 'public/fallback-*.js', 'public/workbox-*.js'];
  run('git', ['restore', ...generated]);
  run('git', ['clean', '-f', '--', ...generated]);
}

if (run('git', ['status', '--porcelain', '--', 'public'])) {
  console.error('public/ has uncommitted changes and the build would overwrite them. Commit or restore them first.');
  process.exit(1);
}
ensureCertificate();

let app;
const stop = () => {
  app?.kill();
  restoreGeneratedFiles();
  process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

console.log('Building…');
try {
  run('npm', ['run', 'build']);
} catch (error) {
  console.error(error.stdout, error.stderr);
  restoreGeneratedFiles();
  process.exit(1);
}

app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(APP_PORT)], { stdio: ['ignore', 'ignore', 'inherit'] });
app.on('exit', (code) => {
  console.error(`The app stopped (code ${code}).`);
  stop();
});

https.createServer({ key: readFileSync(file('server.key')), cert: readFileSync(file('server.crt')) }, (req, res) => {
  const upstream = http.request({ host: '127.0.0.1', port: APP_PORT, method: req.method, path: req.url, headers: req.headers }, (reply) => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
  });
  upstream.on('error', () => res.writeHead(502).end());
  req.pipe(upstream);
}).listen(HTTPS_PORT);

http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert' }).end(readFileSync(file('ca.crt')));
}).listen(CERT_PORT);

console.log(`
On the iPhone, in Safari, on the same Wi-Fi:
  1. First time only, install the certificate: http://${HOST}:${CERT_PORT}
     (if that name doesn't open: http://${IP}:${CERT_PORT})
  2. Open ¿Cuánto?: https://${HOST}:${HTTPS_PORT}
Press Ctrl+C here to stop.
`);

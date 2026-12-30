import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const nodeDir = dirname(process.execPath);
const npm = ['../lib/node_modules/npm/bin/npm-cli.js', 'node_modules/npm/bin/npm-cli.js', '../share/nodejs/npm/bin/npm-cli.js']
  .map(path => join(nodeDir, path)).find(existsSync);
assert.ok(npm, 'Install npm alongside Node before running this check');
const site = mkdtempSync(join(tmpdir(), 'site-toolkit-'));
const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SITE_URL: 'https://example.com', SOURCE_COMMIT: 'a'.repeat(40), PUBLIC_RECAPTCHA_SITE_KEY: 'test-site-key' };
for (const name of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_TOKEN', 'LEAD_TO', 'RECAPTCHA_SECRET', 'RECAPTCHA_VERIFY_URL', 'TINA_CLIENT_ID', 'TINA_TOKEN']) delete env[name];
const template = join(root, 'skills/site-bootstrap-adm/assets/site');
const generated = ['node_modules', 'dist', '.astro', 'public/admin', 'tina/__generated__'].map(path => join(template, path));
// Stands in for Google's siteverify endpoint: the token picks the verdict.
const verdicts = {
  good: { success: true, score: 0.9, action: 'contact' },
  low: { success: true, score: 0.1, action: 'contact' },
  'wrong-action': { success: true, score: 0.9, action: 'other' },
  bad: { success: false, 'error-codes': ['invalid-input-response'] },
};
let verifier;
let server;
let base;
const running = () => server.exitCode === null && server.signalCode === null;
async function waitForServer(attempts = 100, lastError = 'no response yet') {
  assert.ok(running(), `production server exited: ${server.exitCode ?? server.signalCode}`);
  if (base) {
    try {
      const response = await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.text()).trim() === 'ok') return;
      lastError = `health check answered ${response.status}`;
    } catch (error) {
      lastError = String(error);
    }
  }
  assert.ok(attempts > 1, `production server did not become ready: ${lastError}`);
  await delay(100);
  return waitForServer(attempts - 1, lastError);
}
try {
  cpSync(template, site, { recursive: true, filter: path => !generated.includes(path) });
  // Random words, so the page can show them only by reading the content file.
  const content = { title: `Title ${randomUUID()}`, text: `Text ${randomUUID()}` };
  writeFileSync(join(site, 'content/home.json'), JSON.stringify(content));
  const lock = join(site, 'tina/tina-lock.json');
  const lockBefore = readFileSync(lock, 'utf8');
  for (const args of [['ci', '--ignore-scripts', '--no-audit', '--no-fund'], ['exec', 'tinacms', '--', 'build', '--local', '--skip-cloud-checks'], ['run', 'check'], ['run', 'build']]) {
    const result = spawnSync(process.execPath, [npm, ...args], { cwd: site, env, stdio: 'inherit' });
    assert.equal(result.status, 0, `npm ${args.join(' ')} failed`);
  }
  assert.equal(readFileSync(lock, 'utf8'), lockBefore, 'tina/tina-lock.json is stale: run npx tinacms build --local --skip-cloud-checks and commit it');
  verifier = createServer(async (request, response) => {
    const form = new URLSearchParams(await new Promise(resolve => { let text = ''; request.on('data', chunk => (text += chunk)); request.on('end', () => resolve(text)); }));
    if (form.get('secret') !== 'test-secret') return response.writeHead(400).end();
    if (form.get('response') === 'down') return response.writeHead(500).end();
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(verdicts[form.get('response')] ?? verdicts.bad));
  });
  await new Promise(resolve => verifier.listen(0, '127.0.0.1', resolve));
  server = spawn(process.execPath, ['dist/server/entry.mjs'], { cwd: site, env: { ...env, HOST: '127.0.0.1', PORT: '0', ASTRO_NODE_LOGGING: 'enabled', RECAPTCHA_SECRET: 'test-secret', RECAPTCHA_VERIFY_URL: `http://127.0.0.1:${verifier.address().port}/` }, stdio: ['ignore', 'pipe', 'inherit'] });
  let output = '';
  server.stdout.on('data', chunk => {
    process.stdout.write(chunk);
    output = (output + chunk).slice(-4096);
    base = /http:\/\/127\.0\.0\.1:\d+/.exec(output)?.[0] ?? base;
  });
  await waitForServer();
  const home = await fetch(base);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  const html = await home.text();
  assert.match(html, /https:\/\/example.com\//);
  const shown = tag => new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`).exec(html)?.[1];
  assert.deepEqual({ title: shown('title'), heading: shown('h1'), text: shown('p') }, { title: content.title, heading: content.title, text: content.text });
  assert.equal((await fetch(`${base}/not-a-page`)).status, 404);
  const robots = await fetch(`${base}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Disallow: \//);
  const marker = await fetch(`${base}/build.json`);
  assert.equal(marker.status, 200);
  assert.equal((await marker.json()).commit, env.SOURCE_COMMIT);
  const health = await fetch(`${base}/healthz`);
  assert.match(health.headers.get('content-type'), /text\/plain/);
  const admin = await fetch(`${base}/admin/index.html`);
  assert.equal(admin.status, 200);
  assert.match(await admin.text(), /<html/i);
  const contact = await (await fetch(`${base}/contact/`)).text();
  assert.match(contact, /data-site-key="test-site-key"/);
  const post = (body, type = 'application/json') => fetch(`${base}/api/contact`, { method: 'POST', headers: { 'Content-Type': type }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const message = { name: 'Test Person', email: 'test@example.com', message: 'Hello' };
  assert.equal((await post('name=x', 'application/x-www-form-urlencoded')).status, 415);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post({ ...message, email: 'not-an-email', recaptchaToken: 'good' })).status, 400);
  for (const recaptchaToken of ['', 'bad', 'low', 'wrong-action']) assert.equal((await post({ ...message, recaptchaToken })).status, 403, `token "${recaptchaToken}" must be rejected`);
  assert.deepEqual(await (await post({ ...message, recaptchaToken: 'down' })).json(), { error: 'captcha_unavailable' });
  // A good token passes reCAPTCHA; this run has no SMTP settings, so the request stops there.
  assert.deepEqual(await (await post({ ...message, recaptchaToken: 'good' })).json(), { error: 'not_configured' });
  console.log('Fresh template: install, Tina editor build, check, build, standalone server, home, static asset, 404, health, source marker, editor page and reCAPTCHA-protected contact endpoint passed.');
} finally {
  if (server && running()) {
    server.kill('SIGTERM');
    await new Promise(resolve => server.once('exit', resolve));
  }
  verifier?.close();
  rmSync(site, { recursive: true, force: true });
}

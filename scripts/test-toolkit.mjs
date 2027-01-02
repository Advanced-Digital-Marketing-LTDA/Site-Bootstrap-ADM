import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  for (const args of [['ci', '--ignore-scripts', '--no-audit', '--no-fund'], ['exec', 'tinacms', '--', 'build', '--local', '--skip-cloud-checks'], ['run', 'check'], ['run', 'lint'], ['test'], ['run', 'build']]) {
    const result = spawnSync(process.execPath, [npm, ...args], { cwd: site, env, stdio: 'inherit' });
    assert.equal(result.status, 0, `npm ${args.join(' ')} failed`);
  }
  assert.equal(readFileSync(lock, 'utf8'), lockBefore, 'tina/tina-lock.json is stale: run npx tinacms build --local --skip-cloud-checks and commit it');
  server = spawn(process.execPath, ['dist/server/entry.mjs'], { cwd: site, env: { ...env, HOST: '127.0.0.1', PORT: '0', ASTRO_NODE_LOGGING: 'enabled' }, stdio: ['ignore', 'pipe', 'inherit'] });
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
  for (const part of [`<title>${content.title}</title>`, `<h1>${content.title}</h1>`, `<p>${content.text}</p>`]) assert.ok(html.includes(part), `the home page does not show ${part}`);
  assert.equal((await fetch(`${base}/not-a-page`)).status, 404);
  const robots = await fetch(`${base}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Disallow: \//);
  const marker = await fetch(`${base}/build.json`);
  assert.equal(marker.status, 200);
  assert.equal((await marker.json()).commit, env.SOURCE_COMMIT);
  const health = await fetch(`${base}/healthz`);
  assert.match(health.headers.get('content-type'), /text\/plain/);
  for (const path of ['/admin/index.html', '/contact/']) assert.equal((await fetch(`${base}${path}`)).status, 200, `${path} is missing`);
  console.log('Fresh template: install, Tina editor build, check, lint, contact form properties, build, standalone server, home, static asset, 404, health, source marker, editor page and contact page passed.');
} finally {
  if (server && running()) {
    server.kill('SIGTERM');
    await new Promise(resolve => server.once('exit', resolve));
  }
  rmSync(site, { recursive: true, force: true });
}

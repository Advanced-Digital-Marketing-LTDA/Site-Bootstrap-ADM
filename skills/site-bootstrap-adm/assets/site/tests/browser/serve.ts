// Starts the built site with a working contact form, for the browser tests. /mail on PORT + 1 gives the emails received
// since it was last read.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startReceivers } from '../receivers.ts';

const port = Number(process.env.PORT);
const { mail, settings, cert } = await startReceivers();
const certificate = join(mkdtempSync(join(tmpdir(), 'site-')), 'receiver.pem');
writeFileSync(certificate, cert);
createServer((_, response) => response.end(JSON.stringify(mail.splice(0)))).listen(port + 1, '127.0.0.1');
const site = spawn(process.execPath, ['dist/server/entry.mjs'], {
  env: { ...process.env, ...settings, HOST: '127.0.0.1', NODE_EXTRA_CA_CERTS: certificate },
  stdio: 'inherit',
});
site.on('exit', (code) => process.exit(code ?? 1));
process.on('SIGTERM', () => site.kill());

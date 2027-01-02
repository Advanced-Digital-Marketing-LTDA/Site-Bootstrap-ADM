// Local stand-ins for the two services the contact form uses: an email server and Google's reCAPTCHA check.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import PostalMime, { type Email } from 'postal-mime';
import { generate } from 'selfsigned';
import { SMTPServer } from 'smtp-server';

/** What the stand-in for Google answers. A test sends it as the reCAPTCHA token. */
export type Answer = { status?: number; body: unknown };
export type Refusal = 'login' | 'recipient' | 'message';
export const token = (answer: Answer) => JSON.stringify(answer);
export const verdict = (score: number, action = 'contact', success = true) => token({ body: { success, score, action } });

const port = (server: { address(): AddressInfo | string | null }) => (server.address() as AddressInfo).port;

export async function startReceivers() {
  const mail: { to: string[]; email: Email }[] = [];
  const state: { refuses?: Refusal } = {};
  const { cert, private: key } = await generate([{ name: 'commonName', value: '127.0.0.1' }], {
    keySize: 2048,
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip: '127.0.0.1' }] }],
  });
  const smtp = new SMTPServer({
    key,
    cert,
    disableReverseLookup: true,
    onAuth: (_, __, done) => (state.refuses === 'login' ? done(new Error('login refused')) : done(null, { user: 'site' })),
    onRcptTo: (_, __, done) => done(state.refuses === 'recipient' ? new Error('recipient refused') : null),
    onData(stream, session, done) {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', async () => {
        if (state.refuses === 'message') return done(new Error('message refused'));
        mail.push({ to: session.envelope.rcptTo.map(({ address }) => address), email: await PostalMime.parse(Buffer.concat(chunks)) });
        done();
      });
    },
  });
  smtp.server.on('connection', (socket) => socket.setNoDelay());
  // The sender closes the connection when it gives up.
  smtp.on('error', () => {});
  await new Promise<void>((ready) => smtp.listen(0, '127.0.0.1', ready));
  const google = createServer(async (request, response) => {
    let form = '';
    for await (const chunk of request) form += chunk;
    const { status = 200, body } = JSON.parse(new URLSearchParams(form).get('response') ?? '') as Answer;
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise<void>((ready) => google.listen(0, '127.0.0.1', ready));
  const settings = {
    RECAPTCHA_SECRET: 'secret',
    RECAPTCHA_VERIFY_URL: `http://127.0.0.1:${port(google)}/`,
    // An address, because the site would look a name up on the network.
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(port(smtp.server)),
    SMTP_USER: 'site@example.com',
    SMTP_TOKEN: 'token',
    LEAD_TO: 'owner@example.com',
  };
  const stop = async () => {
    await new Promise<void>((done) => smtp.close(done));
    await new Promise((done) => google.close(done));
  };
  return { mail, state, settings, cert, stop };
}

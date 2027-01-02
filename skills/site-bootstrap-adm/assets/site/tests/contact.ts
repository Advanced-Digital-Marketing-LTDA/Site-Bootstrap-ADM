// Calls the contact endpoint with a running email server and a stand-in for Google.
import tls from 'node:tls';
import type { APIContext } from 'astro';
import { afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { POST } from '../src/pages/api/contact';
import { startReceivers, verdict } from './receivers';

export let receivers: Awaited<ReturnType<typeof startReceivers>>;

beforeAll(async () => {
  receivers = await startReceivers();
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), receivers.cert]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => receivers.stop());
beforeEach(() => {
  receivers.state.refuses = undefined;
  for (const [name, value] of Object.entries(receivers.settings)) vi.stubEnv(name, value);
});

export const good = verdict(0.9);

/** The endpoint's whole answer to one request. */
export function post(body: BodyInit, type?: string) {
  const request = new Request('http://localhost/api/contact', { method: 'POST', headers: type ? { 'Content-Type': type } : {}, body });
  return POST({ request } as APIContext);
}

/** Sends one form, and returns the answer and the emails that it caused. */
export async function submit(body: unknown, type = 'application/json') {
  receivers.mail.length = 0;
  const response = await post(typeof body === 'string' ? body : JSON.stringify(body), type);
  return { status: response.status, mail: [...receivers.mail] };
}

/** What a form that sends nothing gets. */
export const refused = (status: number) => ({ status, mail: [] });

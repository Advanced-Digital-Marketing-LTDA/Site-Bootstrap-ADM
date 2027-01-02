import * as fc from 'fast-check';
import { expect, test, vi } from 'vitest';
import { good, post, receivers, refused, submit } from './contact';
import { token, verdict } from './receivers';
import { visitor } from './visitors';

type Sent = { name: string; email: string; message: string };
const json = (sent: object) => post(JSON.stringify(sent), 'application/json');

/** Every way a form can end, and a request that ends that way. */
const endings = {
  sent: (sent: Sent) => json({ ...sent, recaptchaToken: good }),
  'not JSON': (sent: Sent) => post(JSON.stringify({ ...sent, recaptchaToken: good }), 'text/plain'),
  unusable: (sent: Sent) => json({ ...sent, name: '', recaptchaToken: good }),
  'refused by reCAPTCHA': (sent: Sent) => json({ ...sent, recaptchaToken: verdict(0) }),
  'not checked by reCAPTCHA': (sent: Sent) => json({ ...sent, recaptchaToken: token({ status: 500, body: {} }) }),
  'not set up': (sent: Sent) => {
    vi.stubEnv('LEAD_TO', undefined);
    return json({ ...sent, recaptchaToken: good });
  },
  'refused by the email server': (sent: Sent) => {
    receivers.state.refuses = 'login';
    return json({ ...sent, recaptchaToken: good });
  },
};
const ending = fc.constantFrom(...(Object.keys(endings) as (keyof typeof endings)[]));

/** The answer to a form that ends this way, which nothing may store. */
async function answer(how: keyof typeof endings, sent: Sent) {
  receivers.state.refuses = undefined;
  vi.stubEnv('LEAD_TO', receivers.settings.LEAD_TO);
  const response = await endings[how](sent);
  expect(response.headers.get('cache-control')).toBe('no-store');
  return (await response.json()) as { ok?: boolean; error?: string };
}

test('an answer says that the message was sent, or gives a reason that no other problem has', () =>
  fc.assert(
    fc.property(visitor, visitor, ending, ending, async (sent, another, how, other) => {
      const [first, second] = [await answer(how, sent), await answer(other, another)];
      for (const [way, { ok, error }] of [[how, first], [other, second]] as const) {
        expect({ ok, explained: Boolean(error) }).toEqual(way === 'sent' ? { ok: true, explained: false } : { ok: undefined, explained: true });
      }
      expect(first.error === second.error).toBe(how === other);
    }),
  ));

test('a valid email address among other text is refused', () =>
  fc.assert(
    fc.property(visitor, fc.string({ unit: 'grapheme-ascii', minLength: 1 }).filter((extra) => extra.trim() !== ''), fc.boolean(), async (sent, extra, first) => {
      const email = first ? `${extra} ${sent.email}` : `${sent.email} ${extra}`;
      expect(await submit({ ...sent, email, recaptchaToken: good })).toEqual(refused(400));
    }),
  ));

test('JSON may name its character set, and a form without a type is refused', () =>
  fc.assert(
    fc.property(visitor, fc.constantFrom('', ';charset=utf-8', '; charset=UTF-8'), async (sent, set) => {
      const body = { ...sent, recaptchaToken: good };
      expect((await submit(body, `application/json${set}`)).mail).toHaveLength(1);
      receivers.mail.length = 0;
      expect((await post(new TextEncoder().encode(JSON.stringify(body)))).status).toBe(415);
      expect(receivers.mail).toEqual([]);
    }),
  ));

test('line breaks in a name become one space in the subject', () =>
  fc.assert(
    fc.property(visitor, fc.array(fc.stringMatching(/^[A-Za-z]{1,8}$/), { minLength: 2, maxLength: 4 }), fc.stringMatching(/^[\r\n]{1,4}$/), async (sent, words, breaks) => {
      const subject = async (mark: string) =>
        (await submit({ ...sent, name: words.join(mark), recaptchaToken: good })).mail.map(({ email }) => email.subject);
      const typed = await subject(breaks);
      expect(typed).toEqual(await subject(' '));
      expect(typed[0]).toContain(words.join(' '));
    }),
  ));

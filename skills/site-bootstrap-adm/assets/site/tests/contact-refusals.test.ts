import * as fc from 'fast-check';
import { expect, test, vi } from 'vitest';
import { good, receivers, refused, submit } from './contact';
import { token, verdict, type Refusal } from './receivers';
import { visitor } from './visitors';

test('only a successful check of this form with a score of at least 0.5 sends the message', () => {
  const score = fc.oneof(fc.constantFrom(0.5, 0.5 - Number.EPSILON, 0, 1), fc.double({ min: 0, max: 1, noNaN: true }));
  const action = fc.oneof(fc.constant('contact'), fc.string());
  return fc.assert(
    fc.property(visitor, score, action, fc.boolean(), async (sent, value, name, success) => {
      const { status, mail } = await submit({ ...sent, recaptchaToken: verdict(value, name, success) });
      const passes = success && name === 'contact' && value >= 0.5;
      expect({ status, sent: mail.length }).toEqual(passes ? { status: 200, sent: 1 } : { status: 403, sent: 0 });
    }),
  );
});

test('a verdict with a missing part refuses the message', () => {
  const whole = { success: true, score: 1, action: 'contact' };
  const kept = fc.subarray(Object.entries(whole), { maxLength: 2 }).map((parts) => Object.fromEntries(parts));
  return fc.assert(
    fc.property(visitor, fc.oneof(kept, fc.constant([])), async (sent, body) => {
      expect(await submit({ ...sent, recaptchaToken: token({ body }) })).toEqual(refused(403));
    }),
  );
});

test('a reCAPTCHA check without a verdict, or a form without a token, sends nothing', () => {
  const answer = fc.oneof(
    fc.integer({ min: 400, max: 599 }).map((status) => ({ status, body: { success: true, score: 1, action: 'contact' } })),
    fc.constantFrom('', '{', 'null').map((body) => ({ body })),
    fc.constantFrom('invalid-input-secret', 'missing-input-secret').map((code) => ({
      body: { success: true, score: 1, action: 'contact', 'error-codes': [code] },
    })),
  );
  return fc.assert(
    fc.property(visitor, answer, async (sent, given) => {
      expect(await submit({ ...sent, recaptchaToken: token(given) })).toEqual(refused(503));
      expect(await submit(sent)).toEqual(refused(403));
    }),
  );
});

test('a message that could not be sent is never reported as sent', () =>
  fc.assert(
    fc.property(visitor, fc.constantFrom<Refusal>('login', 'recipient', 'message'), async (sent, refuses) => {
      receivers.state.refuses = refuses;
      expect(await submit({ ...sent, recaptchaToken: good })).toEqual(refused(502));
      receivers.state.refuses = undefined;
      expect((await submit({ ...sent, recaptchaToken: good })).mail).toHaveLength(1);
    }),
  ));

test('a missing setting never lets a message through or reports it as sent', () => {
  const needed = ['RECAPTCHA_SECRET', 'SMTP_HOST', 'SMTP_USER', 'SMTP_TOKEN', 'LEAD_TO'] as const;
  return fc.assert(
    fc.property(visitor, fc.subarray([...needed], { minLength: 1 }), async (sent, missing) => {
      for (const name of needed) vi.stubEnv(name, missing.includes(name) ? undefined : receivers.settings[name]);
      expect(await submit({ ...sent, recaptchaToken: good })).toEqual(refused(503));
    }),
  );
});

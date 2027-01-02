import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { good, refused, submit } from './contact';
import { visitor } from './visitors';

test.each([
  ['name', 2, 120],
  ['message', 1, 2000],
] as const)('%s is accepted exactly when its length is within the limits', (field, low, high) => {
  const size = fc.oneof(fc.constantFrom(low - 1, low, high, high + 1), fc.integer({ min: 0, max: high * 2 }));
  return fc.assert(
    fc.property(visitor, size, fc.constantFrom('', ' '), async (sent, length, edge) => {
      const { status, mail } = await submit({ ...sent, [field]: `${edge}${'x'.repeat(length)}${edge}`, recaptchaToken: good });
      const fits = length >= low && length <= high;
      expect({ status, sent: mail.length }).toEqual(fits ? { status: 200, sent: 1 } : { status: 400, sent: 0 });
    }),
  );
});

test('an email address is accepted only up to 320 characters', () =>
  fc.assert(
    fc.property(visitor, fc.oneof(fc.constantFrom(320, 321), fc.integer({ min: 6, max: 640 })), async (sent, length) => {
      const { status } = await submit({ ...sent, email: `${'x'.repeat(length - 4)}@a.b`, recaptchaToken: good });
      expect(status).toBe(length <= 320 ? 200 : 400);
    }),
  ));

test('a form with one unusable field sends nothing', () => {
  const notText = fc.oneof(fc.constant(undefined), fc.constant(null), fc.integer(), fc.boolean(), fc.array(fc.string()), fc.constant({}));
  const badEmail = fc.oneof(
    fc.string().filter((value) => !value.includes('@')),
    fc.tuple(fc.emailAddress(), fc.constantFrom('@', ' ', '\n')).map(([email, mark]) => email.replace('@', `@${mark}`)),
    fc.emailAddress().map((email) => email.replaceAll('.', '')),
  );
  const damage = fc.oneof(
    fc.record({ field: fc.constantFrom('name', 'email', 'message'), value: notText }),
    fc.record({ field: fc.constant('email'), value: badEmail }),
  );
  return fc.assert(
    fc.property(visitor, damage, async (sent, { field, value }) => {
      expect(await submit({ ...sent, [field]: value, recaptchaToken: good })).toEqual(refused(400));
    }),
  );
});

test('a body that is not a JSON object sends nothing', () =>
  fc.assert(
    fc.property(visitor, fc.nat(), fc.constantFrom('cut', 'list', 'type'), async (sent, at, how) => {
      const whole = JSON.stringify({ ...sent, recaptchaToken: good });
      if (how === 'type') expect(await submit(whole, 'text/plain')).toEqual(refused(415));
      else expect(await submit(how === 'cut' ? whole.slice(0, at % whole.length) : `[${whole}]`)).toEqual(refused(400));
    }),
  ));

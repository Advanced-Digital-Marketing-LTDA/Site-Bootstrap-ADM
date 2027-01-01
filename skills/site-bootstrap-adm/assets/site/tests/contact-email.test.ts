import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { good, receivers, submit } from './contact';
import { text, visitor } from './visitors';

test('a valid message reaches the owner once and can be answered', () =>
  fc.assert(
    fc.property(visitor, async (sent) => {
      const { status, mail } = await submit({ ...sent, recaptchaToken: good });
      expect(status).toBe(200);
      expect(mail).toHaveLength(1);
      const [{ to, email }] = mail;
      expect(to).toEqual([receivers.settings.LEAD_TO]);
      expect(email.replyTo?.map(({ address }) => address?.toLowerCase())).toEqual([sent.email.toLowerCase()]);
      for (const value of [sent.name, sent.email, sent.message]) expect(email.text).toContain(value.trim());
    }),
  ));

test('spaces around a field change nothing in the email', () =>
  fc.assert(
    fc.property(visitor, text(2, 120), async (sent, name) => {
      const plain = await submit({ name: name.trim(), email: sent.email, message: sent.message.trim(), recaptchaToken: good });
      const spaced = await submit({ name: ` ${name} `, email: ` ${sent.email} `, message: `\n${sent.message}\n`, recaptchaToken: good });
      const content = ({ mail }: typeof plain) => mail.map(({ email }) => [email.subject, email.text, email.replyTo]);
      expect(content(spaced)).toEqual(content(plain));
    }),
  ));

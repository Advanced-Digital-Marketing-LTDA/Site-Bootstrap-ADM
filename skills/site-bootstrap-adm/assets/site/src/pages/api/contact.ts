import process from 'node:process';
import type { APIRoute } from 'astro';
import nodemailer from 'nodemailer';
import { verifyRecaptcha } from '../../lib/recaptcha';

export const prerender = false;

const reply = (status: number, error?: string) =>
  Response.json(error ? { error } : { ok: true }, { status, headers: { 'Cache-Control': 'no-store' } });

const field = (body: Record<string, unknown>, key: string) => (typeof body[key] === 'string' ? body[key].trim() : '');

export const POST: APIRoute = async ({ request }) => {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, 'json_required');
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return reply(400, 'invalid');
    body = parsed;
  } catch {
    return reply(400, 'invalid');
  }
  const name = field(body, 'name');
  const email = field(body, 'email');
  const message = field(body, 'message');
  const valid =
    name.length >= 2 && name.length <= 120 &&
    email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
    message.length >= 1 && message.length <= 2000;
  if (!valid) return reply(400, 'invalid');

  try {
    if (!(await verifyRecaptcha(field(body, 'recaptchaToken'), 'contact'))) return reply(403, 'captcha');
  } catch (error) {
    console.error('Contact form: reCAPTCHA could not be checked:', error instanceof Error ? error.message : error);
    return reply(503, 'captcha_unavailable');
  }

  const { SMTP_HOST, SMTP_PORT = '587', SMTP_USER, SMTP_TOKEN, LEAD_TO } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_TOKEN || !LEAD_TO) {
    console.error('Contact form: SMTP_HOST, SMTP_USER, SMTP_TOKEN and LEAD_TO must be set');
    return reply(503, 'not_configured');
  }
  const port = Number(SMTP_PORT);
  try {
    await nodemailer
      .createTransport({
        host: SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: true,
        auth: { user: SMTP_USER, pass: SMTP_TOKEN },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      })
      .sendMail({
        from: { name: 'Website contact form', address: SMTP_USER },
        to: LEAD_TO,
        replyTo: { name, address: email },
        subject: `Website message from ${name.replace(/[\r\n]+/g, ' ')}`,
        // Programs that read email can lose a line break from a mix of kinds.
        text: `Name: ${name}\nEmail: ${email}\n\n${message}`.replace(/\r\n?/g, '\n'),
      });
  } catch (error) {
    console.error('Contact form: sending failed:', error instanceof Error ? error.message : error);
    return reply(502, 'send_failed');
  }
  return reply(200);
};

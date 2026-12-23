import nodemailer from 'nodemailer';
import type { Config } from '../../config.js';

export interface MailMessage {
  to: string[];
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

/** Generic SMTP mailer (ROADMAP §9.4). Returns null when SMTP is not configured. */
export function createSmtpMailer(config: Config): Mailer | null {
  const smtp = config.smtp;
  if (!smtp) return null;
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass ?? '' } : undefined,
    pool: false,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send(msg) {
      await transport.sendMail({
        from: smtp.from,
        to: msg.to.join(', '),
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      });
    },
  };
}

/** Reduces an SMTP error to a short, credential-free message. */
export function describeMailError(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  const parts = [e.code, e.responseCode ? `SMTP ${e.responseCode}` : undefined].filter(Boolean);
  const msg = (e.message ?? 'Email delivery failed')
    .replace(/[\r\n]+/g, ' ')
    .replace(/(pass(word)?|auth)\S*/gi, '[redacted]')
    .slice(0, 200);
  return [parts.join(' '), msg].filter(Boolean).join(': ').slice(0, 300);
}

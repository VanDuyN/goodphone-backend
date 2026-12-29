import { createTransport } from 'nodemailer';
import type { Logger } from 'pino';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Sends one mail, or rejects when the mail server does not take it. */
export type SendMail = (mail: Mail) => Promise<void>;

const TIMEOUT_MS = 15_000;

export function createSmtpMailer(url: string, from: string): SendMail {
  const transport = createTransport(
    {
      url,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    },
    { from },
  );
  return async (mail) => {
    await transport.sendMail(mail);
  };
}

/** Shows mails in the log instead of sending them. Never for production: they contain secrets. */
export function createLogMailer(logger: Logger): SendMail {
  return (mail) => {
    logger.info({ mail }, 'mail not sent: SMTP_URL is empty');
    return Promise.resolve();
  };
}

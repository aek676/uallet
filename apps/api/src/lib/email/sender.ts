import { createTransport } from "nodemailer";

export type Email = { to: string; subject: string; text: string };

export type EmailSender = {
  /**
   * Rejects with `EmailNotSent` if the server doesn't take the email. It
   * carries no address and no content, so it can be logged.
   */
  send(email: Email): Promise<void>;
  close(): void;
};

/**
 * The server refused the email or couldn't be reached. Only what can be logged:
 * the server's reply can quote the recipient, and the email holds a code.
 */
export class EmailNotSent extends Error {
  /** nodemailer's (`ECONNECTION`, `EENVELOPE`…). */
  readonly code: string | undefined;
  /** The SMTP reply's. */
  readonly responseCode: number | undefined;

  constructor(code: string | undefined, responseCode: number | undefined) {
    super("The SMTP server didn't take the email");
    this.name = "EmailNotSent";
    this.code = code;
    this.responseCode = responseCode;
  }
}

function reasonOf(error: unknown): EmailNotSent {
  if (typeof error !== "object" || error === null) {
    return new EmailNotSent(undefined, undefined);
  }
  const code = "code" in error ? error.code : undefined;
  const responseCode = "responseCode" in error ? error.responseCode : undefined;
  return new EmailNotSent(
    typeof code === "string" ? code : undefined,
    typeof responseCode === "number" ? responseCode : undefined,
  );
}

/**
 * Sends over SMTP: `url` is `smtp://` (STARTTLS when the server offers it) or
 * `smtps://`, with the credentials in it. Production changes the URL and
 * `from`, not the code.
 */
export function createSmtpSender({
  url,
  from,
}: {
  url: string;
  from: string;
}): EmailSender {
  const transport = createTransport(url);
  return {
    async send({ to, subject, text }) {
      try {
        await transport.sendMail({ from, to, subject, text });
      } catch (error) {
        throw reasonOf(error);
      }
    },
    close() {
      transport.close();
    },
  };
}

import { type Email, EmailNotSent, type EmailSender } from "#/lib/email-sender";

/**
 * An `EmailSender` that keeps what it's given, for unit tests. `failing`
 * makes every send fail as an unreachable server would.
 */
export function createEmailOutbox(): EmailSender & {
  sent: Email[];
  failing: boolean;
} {
  const outbox = {
    sent: [] as Email[],
    failing: false,
    send(email: Email) {
      if (outbox.failing) {
        return Promise.reject(new EmailNotSent("ECONNECTION", undefined));
      }
      outbox.sent.push(email);
      return Promise.resolve();
    },
    close() {},
  };
  return outbox;
}

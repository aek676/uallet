import { inject } from "vitest";
import { z } from "zod";

const Messages = z.object({
  messages: z.array(z.object({ ID: z.string() })),
});
const Message = z.object({ Text: z.string() });

async function get(path: string): Promise<unknown> {
  const response = await fetch(new URL(path, inject("mailpitUrl")));
  if (!response.ok) {
    throw new Error(`Mailpit answered ${response.status} to ${path}`);
  }
  return response.json();
}

/** The texts of the emails Mailpit caught for `to`, newest first. */
export async function emailsTo(to: string): Promise<string[]> {
  const search = new URLSearchParams({ query: `to:"${to}"` });
  const { messages } = Messages.parse(
    await get(`/api/v1/search?${search.toString()}`),
  );
  return Promise.all(
    messages.map(
      async ({ ID }) => Message.parse(await get(`/api/v1/message/${ID}`)).Text,
    ),
  );
}

/** The code in the newest email to `to`. */
export async function lastCodeTo(to: string): Promise<string> {
  const [text] = await emailsTo(to);
  const code = /\b(\d{6})\b/.exec(text ?? "")?.[1];
  if (code === undefined) throw new Error(`No code was sent to ${to}`);
  return code;
}

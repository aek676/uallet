import { type Cookie, Elysia } from "elysia";

import { SESSION_DAYS } from "#/config/sessions";
import type { AccountNumber } from "#/lib/account-number";

/** Elysia's `cookie` context. */
type Cookies = Record<string, Cookie<unknown>>;

/**
 * The cookie with a student's session token, which scripts can't read.
 * `secure` (the API is on HTTPS) adds `Secure` and the `__Host-` prefix, so no
 * other host or path can set it. Not on `http://localhost`: Safari refuses
 * `Secure` cookies there.
 */
export function createStudentCookie({ secure }: { secure: boolean }) {
  const name = secure ? "__Host-uallet-student" : "uallet-student";
  const set = (cookies: Cookies, value: string, maxAge: number) => {
    cookies[name]?.set({
      value,
      maxAge,
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure,
    });
  };

  return {
    read(cookies: Cookies): string | undefined {
      const value = cookies[name]?.value;
      return typeof value === "string" && value !== "" ? value : undefined;
    },
    write(cookies: Cookies, token: string) {
      set(cookies, token, SESSION_DAYS * 24 * 60 * 60);
    },
    // Not `cookie.remove()`: it does nothing if the request had no cookie.
    clear(cookies: Cookies) {
      set(cookies, "", 0);
    },
  };
}

export type StudentCookie = ReturnType<typeof createStudentCookie>;

/**
 * The `student` macro: the account of the session in the cookie, and its token,
 * to extend it. Only the cookie counts, never a header.
 */
export function studentAuth(
  studentCookie: StudentCookie,
  findSession: (token: string) => Promise<AccountNumber | undefined>,
) {
  return new Elysia().macro({
    student: {
      async resolve({ cookie, status }) {
        const sessionToken = studentCookie.read(cookie);
        const account =
          sessionToken === undefined
            ? undefined
            : await findSession(sessionToken);
        if (sessionToken === undefined || account === undefined) {
          return status(401, { error: "invalid_session" as const });
        }
        return { account, sessionToken };
      },
    },
  });
}

export type StudentAuth = ReturnType<typeof studentAuth>;

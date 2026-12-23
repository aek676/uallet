import { z } from "zod";

/** Who can have a student account. Exact domains: no subdomains. */
export const STUDENT_EMAIL_DOMAINS = ["inlumine.ual.es", "ual.es"] as const;

type ErrorText = (issue: { readonly input?: unknown }) => string;

/** The texts of a form. Functions, so they follow the current language. */
export type StudentEmailErrors = {
  /** Not an email; `issue.input` is `""` when there's nothing. */
  invalid?: ErrorText;
  /** An email, but not from `STUDENT_EMAIL_DOMAINS`. */
  notStudent?: ErrorText;
};

function hasStudentDomain(email: string): boolean {
  return (STUDENT_EMAIL_DOMAINS as readonly string[]).includes(
    email.slice(email.lastIndexOf("@") + 1),
  );
}

/**
 * A student's email, trimmed and lowercase, so one inbox is one account. The
 * API and the wallet's form both use it; only the form passes `errors`.
 */
export function studentEmailSchema(errors: StudentEmailErrors = {}) {
  return z
    .string()
    .trim()
    .toLowerCase()
    .pipe(
      z
        .email({ error: errors.invalid, abort: true })
        .refine(hasStudentDomain, { error: errors.notStudent }),
    );
}

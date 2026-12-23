import {
  STUDENT_EMAIL_DOMAINS,
  studentEmailSchema,
} from "@repo/accounts/student-email";

import { m } from "#/paraglide/messages.js";

/** The API's check of a student's email, with the form's texts. */
export const universityEmailSchema = studentEmailSchema({
  invalid: (issue) =>
    issue.input === "" ? m.email_required() : m.email_invalid(),
  notStudent: () =>
    m.wallet_email_not_university({ domain: STUDENT_EMAIL_DOMAINS[0] }),
});

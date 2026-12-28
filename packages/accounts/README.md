# `@repo/accounts`

Account rules the API and the wallet share. No UI, no network, no texts.

- `email-code`: `EMAIL_CODE_LENGTH` and `EMAIL_CODE_RESEND_MS`, the digits of
  the code that proves an email and how often the API sends one.
- `student-email`: `STUDENT_EMAIL_DOMAINS` and `studentEmailSchema(errors?)`,
  the Zod schema of a student's email (trimmed, lowercase, exact domain). The
  API uses it as is and answers `invalid_email`; the wallet's form passes its
  texts as functions, so they follow the language.
- `passkey-challenge`: `loginChallenge(nonce)`, the bytes a passkey signs to log
  in (`uallet:login:v1:<nonce>`), and `deleteAccountChallenge(nonce)`, those it
  signs to delete the account (`uallet:delete:v1:<nonce>`). The app builds them
  from the API's nonce; neither passes for the other, nor for a payment's
  challenge.

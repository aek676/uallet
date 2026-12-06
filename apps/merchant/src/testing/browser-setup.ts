import { overwriteGetLocale } from "#/paraglide/runtime.js";

// A real browser would detect the machine's language (and save it in
// `localStorage`), so the tests would depend on where they run. The
// assertions still use `m.*()`, but this keeps what a failure shows readable.
overwriteGetLocale(() => "en");

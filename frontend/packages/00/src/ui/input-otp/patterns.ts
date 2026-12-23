/*
 * The three `pattern` values of the `input-otp` library, written out here so a Server Component can import them from
 * `@jourloy/00/ui/input-otp` without loading the library (it creates a React context at import time, which only a
 * client module may do). The strings are identical to the library's `REGEXP_ONLY_*` constants.
 */

/** Digits only. */
export const REGEXP_ONLY_DIGITS = "^\\d+$";
/** Latin letters only. */
export const REGEXP_ONLY_CHARS = "^[a-zA-Z]+$";
/** Latin letters and digits. */
export const REGEXP_ONLY_DIGITS_AND_CHARS = "^[a-zA-Z0-9]+$";

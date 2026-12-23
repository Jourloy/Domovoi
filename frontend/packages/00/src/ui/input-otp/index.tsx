/*
 * No "use client" here on purpose: this file only re-exports; the hooks live in input-otp.tsx.
 * The three pattern constants of the `input-otp` library live in patterns.ts (no import of the library), so a Server
 * Component can use them and an application does not have to depend on `input-otp`.
 */
export {InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator} from "./input-otp";
export type {
	InputOTPProps,
	InputOTPGroupProps,
	InputOTPSlotProps,
	InputOTPSeparatorProps,
} from "./input-otp";
export {REGEXP_ONLY_DIGITS, REGEXP_ONLY_CHARS, REGEXP_ONLY_DIGITS_AND_CHARS} from "./patterns";

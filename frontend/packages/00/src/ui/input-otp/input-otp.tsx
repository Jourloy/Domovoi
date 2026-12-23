"use client";
import {useContext, useState, type ComponentProps} from "react";
import {OTPInput, OTPInputContext} from "input-otp";
import {MinusIcon} from "lucide-react";
import {cn} from "../../utils";
import styles from "./input-otp.module.css";

export type InputOTPProps = ComponentProps<typeof OTPInput>;
export type InputOTPGroupProps = ComponentProps<"div">;
export type InputOTPSlotProps = ComponentProps<"div"> & {
	/** Position of the character this cell shows, from 0 to `maxLength - 1`. */
	index: number;
};
export type InputOTPSeparatorProps = ComponentProps<"div">;

/**
 * One real `<input>` (paste, autofill, `autocomplete="one-time-code"`, screen readers) drawn as separate cells. `maxLength`
 * is required; `pattern` limits the characters (`REGEXP_ONLY_DIGITS`); `value` and `onChange` control it, `onComplete`
 * fires when the code is full. `className` goes to the input, `containerClassName` to the wrapper. Name it with a
 * `Label` (`id` + `htmlFor`) or `aria-label`.
 */
function InputOTP({
	className,
	containerClassName,
	value,
	defaultValue,
	onChange,
	...props
}: InputOTPProps) {
	// The library forwards `defaultValue` to the <input> next to its own `value`, which React reports as an error.
	// An uncontrolled field therefore keeps its text here and always hands the library a `value`.
	const [ownValue, setOwnValue] = useState(typeof defaultValue === "string" ? defaultValue : "");
	const controlled = value !== undefined;
	return (
		<OTPInput
			data-slot="input-otp"
			containerClassName={cn(styles.container, containerClassName)}
			spellCheck={false}
			className={cn(styles.input, className)}
			value={controlled ? value : ownValue}
			onChange={next => {
				if (!controlled) setOwnValue(next);
				onChange?.(next);
			}}
			{...props}
		/>
	);
}

/** Cells that belong together; put a separator between groups ("123 456"). */
function InputOTPGroup({className, ...props}: InputOTPGroupProps) {
	return <div data-slot="input-otp-group" className={cn(styles.group, className)} {...props} />;
}

/** One cell. It only displays: the character and the caret come from the context of the nearest `InputOTP`. */
function InputOTPSlot({index, className, ...props}: InputOTPSlotProps) {
	const inputOTPContext = useContext(OTPInputContext);
	const {char, hasFakeCaret, isActive} = inputOTPContext?.slots[index] ?? {};
	return (
		<div
			data-slot="input-otp-slot"
			data-active={isActive}
			data-filled={char ? "true" : undefined}
			aria-hidden="true"
			className={cn(styles.slot, className)}
			{...props}
		>
			{char}
			{hasFakeCaret ? (
				<div className={styles.caretBox}>
					<div className={styles.caret} />
				</div>
			) : null}
		</div>
	);
}

/**
 * A dash between two groups. Pure decoration: it keeps `role="separator"` like in shadcn but is hidden from assistive
 * technology (the cells are hidden too, so a screen reader meets one field, not a field and stray separators).
 */
function InputOTPSeparator({className, ...props}: InputOTPSeparatorProps) {
	return (
		<div
			data-slot="input-otp-separator"
			role="separator"
			aria-hidden="true"
			className={cn(styles.separator, className)}
			{...props}
		>
			<MinusIcon size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
		</div>
	);
}

export {InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator};

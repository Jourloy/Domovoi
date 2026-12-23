"use client";

import {forwardRef, type ComponentPropsWithoutRef, type CSSProperties, type Ref} from "react";
import {OTPInput, REGEXP_ONLY_DIGITS, type OTPInputProps} from "input-otp";
import {cn} from "../../utils";
import styles from "./otp-code-input.module.css";

export type OtpCodeInputStyle = CSSProperties & {
	[key: `--otp-${string}`]: string | number | undefined;
};

export type OtpCodeInputProps = Omit<
	ComponentPropsWithoutRef<typeof OTPInput>,
	| "value"
	| "onChange"
	| "maxLength"
	| "render"
	| "children"
	| "className"
	| "containerClassName"
	| "style"
	| "pattern"
	| "inputMode"
	| "autoComplete"
	| "pasteTransformer"
	| "ref"
> & {
	value: string;
	onChange: (value: string) => void;
	length?: number;
	className?: string;
	style?: OtpCodeInputStyle;
	inputRef?: Ref<HTMLInputElement>;
};

function joinRefs(...refs: Array<Ref<HTMLInputElement> | undefined>) {
	return (node: HTMLInputElement | null) => {
		for (const ref of refs) {
			if (!ref) continue;
			if (typeof ref === "function") ref(node);
			else ref.current = node;
		}
	};
}

function normalizedLength(length: number | undefined) {
	return Math.max(1, Number.isFinite(length) ? Math.floor(length as number) : 6);
}

function normalizedValue(value: string, length: number) {
	return value.replace(/\D/g, "").slice(0, length);
}

export const OtpCodeInput = forwardRef<HTMLInputElement, OtpCodeInputProps>(function OtpCodeInput(
	{
		value,
		onChange,
		length,
		className,
		style,
		inputRef,
		id,
		name,
		disabled,
		autoFocus,
		required,
		"aria-label": ariaLabel,
		...props
	},
	ref
) {
	const slotCount = normalizedLength(length);
	const safeValue = normalizedValue(value, slotCount);
	const rootStyle = {"--otp-length": slotCount, ...style} as OtpCodeInputStyle;

	return (
		<div className={cn(styles.root, className)} style={rootStyle}>
			<OTPInput
				{...(props as Omit<OTPInputProps, "maxLength" | "onChange" | "value" | "render" | "children">)}
				id={id}
				name={name}
				disabled={disabled}
				autoFocus={autoFocus}
				required={required}
				aria-label={ariaLabel}
				maxLength={slotCount}
				value={safeValue}
				onChange={nextValue => onChange(normalizedValue(nextValue, slotCount))}
				pattern={REGEXP_ONLY_DIGITS}
				inputMode="numeric"
				autoComplete="one-time-code"
				minLength={slotCount}
				pasteTransformer={pasted => normalizedValue(pasted, slotCount)}
				containerClassName={styles.container}
				className={styles.input}
				ref={joinRefs(ref, inputRef)}
				render={({slots}) => (
					<div className={styles.slots} aria-hidden="true">
						{slots.map((slot, index) => (
							<span
								className={cn(styles.slot, slot.char && styles.filled, slot.isActive && styles.active)}
								key={index}
								style={{"--otp-index": index} as OtpCodeInputStyle}
							>
								{slot.char}
								{slot.hasFakeCaret ? <span className={styles.caret} /> : null}
							</span>
						))}
					</div>
				)}
			/>
		</div>
	);
});

export type {OTPInputProps};

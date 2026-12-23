"use client";
/*
 * A client module: it hands the thumbs a function (the spoken value), which a Server Component cannot pass to a client
 * component. The slider itself is still rendered from Server Components, with plain props.
 */
import {useCallback} from "react";
import {Slider as SliderPrimitive} from "@base-ui/react/slider";
import {mergeClassName} from "../_internal";
import styles from "./slider.module.css";

type SliderValue = number | readonly number[];

export type SliderProps<Value extends SliderValue = SliderValue> = SliderPrimitive.Root.Props<Value> & {
	/**
	 * Accessible names of the thumbs, one per thumb in order (`["Минимум", "Максимум"]`). Not in shadcn. Without a
	 * visible label a thumb has no name, so name each one here; a single thumb also takes the root `aria-label`.
	 */
	thumbLabels?: readonly string[];
	/**
	 * Text a screen reader speaks for a thumb, from the formatted value (`format` and `locale` apply). Not in shadcn.
	 * By default just the formatted value: Base UI's own default adds English "start range" and "end range" to the
	 * thumbs of a range.
	 */
	getAriaValueText?: (formattedValue: string, value: number, index: number) => string;
};

const spokenValue = (formattedValue: string) => formattedValue;

/** How many thumbs the value asks for: one per array item, one for a plain number or no value at all. */
function thumbCount(value: SliderValue | undefined, defaultValue: SliderValue | undefined) {
	const current = value ?? defaultValue;
	return Array.isArray(current) ? Math.max(1, current.length) : 1;
}

/**
 * Single value (`defaultValue={[40]}` or a number) or range (`[25, 50]`, any number of thumbs), horizontal or
 * vertical. The track is 6 px, each thumb 20 px with a 44 px hit area. Name it with `aria-labelledby` pointing at a
 * visible label, or with `aria-label` / `thumbLabels`.
 */
function Slider<Value extends SliderValue = SliderValue>({
	className,
	defaultValue,
	value,
	min = 0,
	max = 100,
	thumbLabels,
	getAriaValueText = spokenValue,
	"aria-label": ariaLabel,
	"aria-describedby": ariaDescribedBy,
	...props
}: SliderProps<Value>) {
	const count = thumbCount(value, defaultValue);
	const invalid = props["aria-invalid"] != null && props["aria-invalid"] !== false && props["aria-invalid"] !== "false";
	// Base UI puts `aria-invalid` on the group only, but the element a screen reader lands on is the range input inside
	// the thumb. `aria-describedby` is forwarded to the inputs by the thumb itself (see below); the invalid flag is
	// mirrored here, and re-run whenever it flips because the callback changes with it.
	const markInvalid = useCallback(
		(input: HTMLInputElement | null) => {
			if (!input) return;
			if (invalid) input.setAttribute("aria-invalid", "true");
			else input.removeAttribute("aria-invalid");
		},
		[invalid]
	);
	return (
		<SliderPrimitive.Root
			data-slot="slider"
			className={mergeClassName(styles.root, className)}
			defaultValue={defaultValue}
			value={value}
			min={min}
			max={max}
			thumbAlignment="edge"
			aria-label={count > 1 ? ariaLabel : undefined}
			{...props}
		>
			<SliderPrimitive.Control className={styles.control}>
				<SliderPrimitive.Track data-slot="slider-track" className={styles.track}>
					<SliderPrimitive.Indicator data-slot="slider-range" className={styles.range} />
				</SliderPrimitive.Track>
				{Array.from({length: count}, (_, index) => (
					<SliderPrimitive.Thumb
						data-slot="slider-thumb"
						key={index}
						index={index}
						aria-label={thumbLabels?.[index] ?? (count === 1 ? ariaLabel : undefined)}
						aria-describedby={ariaDescribedBy}
						inputRef={markInvalid}
						getAriaValueText={getAriaValueText}
						className={styles.thumb}
					/>
				))}
			</SliderPrimitive.Control>
		</SliderPrimitive.Root>
	);
}

export {Slider};

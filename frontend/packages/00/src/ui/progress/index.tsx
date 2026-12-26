/*
 * No "use client": the parts of Base UI Progress are client modules themselves, and the wrappers hold no hooks, only classes.
 */
import {Progress as ProgressPrimitive} from "@base-ui/react/progress";
import {mergeClassName} from "../_internal";
import styles from "./progress.module.css";
import {intlLocale, uiText} from "../../locale";

export type ProgressProps = ProgressPrimitive.Root.Props;
export type ProgressTrackProps = ProgressPrimitive.Track.Props;
export type ProgressIndicatorProps = ProgressPrimitive.Indicator.Props;
export type ProgressLabelProps = ProgressPrimitive.Label.Props;
export type ProgressValueProps = ProgressPrimitive.Value.Props;

/** What a screen reader says for a bar of unknown length. Base UI's own text for it is English ("indeterminate progress"). */
const indeterminateValueText = () => uiText("Идёт выполнение");

/**
 * A progress bar. `value` is a number from `min` to `max` (0 to 100), or `null` for work of unknown length. Children
 * (`ProgressLabel`, `ProgressValue`) come first, the track and the indicator are added after them. Without a
 * `ProgressLabel` give the bar a name with `aria-label`. The value is formatted for the current language unless `locale` says otherwise;
 * a bar of unknown length reads «Идёт выполнение» (pass `aria-valuetext` or `getAriaValueText` to say something else).
 */
function Progress({className, children, value, locale = intlLocale(), getAriaValueText, ...props}: ProgressProps) {
	// Base UI treats a missing or non-finite value as indeterminate; it would announce its English default text.
	const unknown = value == null || !Number.isFinite(value);
	return (
		<ProgressPrimitive.Root
			value={value}
			locale={locale}
			getAriaValueText={getAriaValueText}
			data-slot="progress"
			className={mergeClassName(styles.root, className)}
			{...(unknown && !getAriaValueText ? {"aria-valuetext": indeterminateValueText()} : null)}
			{...props}
		>
			{children}
			<ProgressTrack>
				<ProgressIndicator />
			</ProgressTrack>
		</ProgressPrimitive.Root>
	);
}

function ProgressTrack({className, ...props}: ProgressTrackProps) {
	return (
		<ProgressPrimitive.Track
			data-slot="progress-track"
			className={mergeClassName(styles.track, className)}
			{...props}
		/>
	);
}

function ProgressIndicator({className, ...props}: ProgressIndicatorProps) {
	return (
		<ProgressPrimitive.Indicator
			data-slot="progress-indicator"
			className={mergeClassName(styles.indicator, className)}
			{...props}
		/>
	);
}

function ProgressLabel({className, ...props}: ProgressLabelProps) {
	return (
		<ProgressPrimitive.Label
			data-slot="progress-label"
			className={mergeClassName(styles.label, className)}
			{...props}
		/>
	);
}

/** The current value as text ("56 %"). It is hidden from assistive technology: the bar itself reports the value. */
function ProgressValue({className, ...props}: ProgressValueProps) {
	return (
		<ProgressPrimitive.Value
			data-slot="progress-value"
			className={mergeClassName(styles.value, className)}
			{...props}
		/>
	);
}

export {Progress, ProgressTrack, ProgressIndicator, ProgressLabel, ProgressValue};

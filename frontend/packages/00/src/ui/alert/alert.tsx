/*
 * No "use client": four plain `<div>`s with classes, so Server Components render an alert with its action button.
 */
import type {ComponentProps} from "react";
import {cn} from "../../utils";
import styles from "./alert.module.css";

/**
 * `default` and `destructive` are the variants of shadcn. `success`, `warning` and `info` are an extension of 00: the
 * status tones of 00.md section 3.3 (status color on its soft background).
 */
export type AlertVariant = "default" | "destructive" | "success" | "warning" | "info";

/** Same shape as shadcn's `VariantProps<typeof alertVariants>`: `null` means the default. */
export type AlertVariantProps = {
	variant?: AlertVariant | null;
};

export type AlertProps = ComponentProps<"div"> & AlertVariantProps;
export type AlertTitleProps = ComponentProps<"div">;
export type AlertDescriptionProps = ComponentProps<"div">;
export type AlertActionProps = ComponentProps<"div">;

const variantClass: Record<AlertVariant, string | undefined> = {
	default: styles.default,
	destructive: styles.destructive,
	success: styles.success,
	warning: styles.warning,
	info: styles.info,
};

/**
 * A callout on the page. `role="alert"` as in shadcn: assistive technology announces it as soon as it appears. For a
 * message that is not urgent (a hint, a confirmation) pass `role="status"`. An icon is the first child (`<svg>`).
 */
function Alert({className, variant, ...props}: AlertProps) {
	const resolved = variant ?? "default";
	return (
		<div
			data-slot="alert"
			data-variant={resolved}
			role="alert"
			className={cn(styles.root, variantClass[resolved], className)}
			{...props}
		/>
	);
}

function AlertTitle({className, ...props}: AlertTitleProps) {
	return <div data-slot="alert-title" className={cn(styles.title, className)} {...props} />;
}

function AlertDescription({className, ...props}: AlertDescriptionProps) {
	return <div data-slot="alert-description" className={cn(styles.description, className)} {...props} />;
}

/** A button or a link at the end of the alert; on a narrow alert it moves under the text. */
function AlertAction({className, ...props}: AlertActionProps) {
	return <div data-slot="alert-action" className={cn(styles.action, className)} {...props} />;
}

export {Alert, AlertTitle, AlertDescription, AlertAction};

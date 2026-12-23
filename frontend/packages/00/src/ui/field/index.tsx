/*
 * No "use client": the family is plain markup (the error list is computed on render, no hooks), so Server Components
 * can compose whole forms from it.
 */
import {Children, cloneElement, isValidElement, type ComponentProps, type ReactNode} from "react";
import {cn} from "../../utils";
import {Label} from "../label";
import {Separator} from "../separator";
import styles from "./field.module.css";

export type FieldOrientation = "vertical" | "horizontal" | "responsive";
export type FieldLegendVariant = "legend" | "label";
export type FieldSetProps = ComponentProps<"fieldset">;
export type FieldLegendProps = ComponentProps<"legend"> & {variant?: FieldLegendVariant};
export type FieldGroupProps = ComponentProps<"div">;
export type FieldProps = ComponentProps<"div"> & {orientation?: FieldOrientation | null};
export type FieldContentProps = ComponentProps<"div">;
export type FieldLabelProps = ComponentProps<typeof Label>;
export type FieldTitleProps = ComponentProps<"div">;
export type FieldDescriptionProps = ComponentProps<"p">;
export type FieldSeparatorProps = ComponentProps<"div"> & {children?: ReactNode};
export type FieldErrorProps = ComponentProps<"div"> & {
	/** Validation results: one message is shown as text, several as a list. `{message}` is the shape zod, valibot and react-hook-form give. */
	errors?: Array<{message?: string} | undefined>;
};

/** A real `<fieldset>`: the group of related controls a screen reader announces with the legend. */
function FieldSet({className, ...props}: FieldSetProps) {
	return <fieldset data-slot="field-set" className={cn(styles.set, className)} {...props} />;
}

/** Caption of a `FieldSet`. `legend` is the heading of the group, `label` is the size of a field label (for nested sets). */
function FieldLegend({className, variant = "legend", ...props}: FieldLegendProps) {
	return (
		<legend
			data-slot="field-legend"
			data-variant={variant}
			className={cn(styles.legend, className)}
			{...props}
		/>
	);
}

/** Stack of fields. It is also the container the `responsive` orientation of its fields measures. */
function FieldGroup({className, ...props}: FieldGroupProps) {
	return <div data-slot="field-group" className={cn(styles.group, className)} {...props} />;
}

const orientationClass: Record<FieldOrientation, string | undefined> = {
	vertical: styles.vertical,
	horizontal: styles.horizontal,
	responsive: styles.responsive,
};

/**
 * One field: label, control, hint and error. Mark the whole block with `data-invalid` (or `data-disabled`) as shadcn does;
 * the control itself still gets `aria-invalid` and `disabled`.
 */
function Field({className, orientation, ...props}: FieldProps) {
	const direction = orientation ?? "vertical";
	return (
		<div
			role="group"
			data-slot="field"
			data-orientation={direction}
			className={cn(styles.field, orientationClass[direction], className)}
			{...props}
		/>
	);
}

/** Column for label and hint when the control sits beside them (`horizontal` and `responsive` fields). */
function FieldContent({className, ...props}: FieldContentProps) {
	return <div data-slot="field-content" className={cn(styles.content, className)} {...props} />;
}

/**
 * A `Label`. Wrapped around a whole `Field` it becomes a choice card.
 *
 * Chrome leaves the text of a `role="group"` out of the name a `<label>` gives its control, so a radio or a checkbox inside
 * `<FieldLabel><Field role="group">…` would have no accessible name at all. A `Field` that is a direct child of the label
 * therefore gets `role="none"` (unless the consumer set a role of their own): the card keeps its look and the control is named
 * by the whole card, title and description together.
 */
function FieldLabel({className, children, ...props}: FieldLabelProps) {
	return (
		<Label data-slot="field-label" className={cn(styles.label, className)} {...props}>
			{Children.map(children, child =>
				isValidElement<FieldProps>(child) &&
				child.type === Field &&
				child.props.role === undefined
					? cloneElement(child, {role: "none"})
					: child
			)}
		</Label>
	);
}

/** Text with the look of a label for what is not a label (a slider, a card title). shadcn gives it `data-slot="field-label"` too. */
function FieldTitle({className, ...props}: FieldTitleProps) {
	return <div data-slot="field-label" className={cn(styles.title, className)} {...props} />;
}

function FieldDescription({className, ...props}: FieldDescriptionProps) {
	return <p data-slot="field-description" className={cn(styles.description, className)} {...props} />;
}

/** A line between sections of a `FieldGroup`; with children the text sits on the line ("или войдите через"). */
function FieldSeparator({children, className, ...props}: FieldSeparatorProps) {
	return (
		<div
			data-slot="field-separator"
			data-content={!!children}
			className={cn(styles.separator, className)}
			{...props}
		>
			<Separator className={styles.line} />
			{children ? (
				<span className={styles.separatorContent} data-slot="field-separator-content">
					{children}
				</span>
			) : null}
		</div>
	);
}

/** Message under the control. Pass children, or `errors` from a validator. Renders nothing when there is no message. */
function FieldError({className, children, errors, ...props}: FieldErrorProps) {
	let content: ReactNode = children;
	if (!content && errors?.length) {
		const messages = [
			...new Set(
				errors.map(error => error?.message).filter((message): message is string => !!message)
			),
		];
		if (messages.length === 1) {
			content = messages[0];
		} else if (messages.length > 1) {
			content = (
				<ul className={styles.errorList}>
					{messages.map(message => (
						<li key={message}>{message}</li>
					))}
				</ul>
			);
		}
	}
	if (!content) return null;
	return (
		<div role="alert" data-slot="field-error" className={cn(styles.error, className)} {...props}>
			{content}
		</div>
	);
}

export {
	Field,
	FieldLabel,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLegend,
	FieldSeparator,
	FieldSet,
	FieldContent,
	FieldTitle,
};

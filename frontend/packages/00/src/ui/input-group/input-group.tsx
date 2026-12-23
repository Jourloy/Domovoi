"use client";
import type {ComponentProps, MouseEvent} from "react";
import {Button, type ButtonProps} from "../button";
import {Input, type InputProps} from "../input";
import {Textarea, type TextareaProps} from "../textarea";
import {mergeClassName} from "../_internal";
import {cn} from "../../utils";
import styles from "./input-group.module.css";

/*
 * "use client": InputGroupAddon carries a click handler (a click on the addon focuses the field), and a handler cannot
 * cross the server boundary. All parts are exported from this one module.
 */

export type InputGroupProps = ComponentProps<"div">;
export type InputGroupAddonAlign = "inline-start" | "inline-end" | "block-start" | "block-end";
export type InputGroupAddonProps = ComponentProps<"div"> & {
	/** Where the addon sits around the field. `inline-*` for `InputGroupInput`, `block-*` for `InputGroupTextarea`. */
	align?: InputGroupAddonAlign | null;
};
export type InputGroupButtonSize = "xs" | "sm" | "icon-xs" | "icon-sm";
export type InputGroupButtonProps = Omit<ButtonProps, "size" | "type"> & {
	size?: InputGroupButtonSize | null;
	type?: "button" | "submit" | "reset";
};
export type InputGroupTextProps = ComponentProps<"span">;
export type InputGroupInputProps = InputProps;
export type InputGroupTextareaProps = TextareaProps;

/** Every control the group lights up for: the parts below, and any custom field marked `data-slot="input-group-control"`. */
const controlSelector = '[data-slot="input-group-control"], input, textarea';

/** The frame: border, radius and focus ring belong to the group, the field inside is bare. */
function InputGroup({className, ...props}: InputGroupProps) {
	return (
		<div data-slot="input-group" role="group" className={cn(styles.root, className)} {...props} />
	);
}

const alignClass: Record<InputGroupAddonAlign, string | undefined> = {
	"inline-start": styles.inlineStart,
	"inline-end": styles.inlineEnd,
	"block-start": styles.blockStart,
	"block-end": styles.blockEnd,
};

/**
 * Icon, text, key or button next to the field. Put it AFTER the field in the DOM (so the Tab order and the screen
 * reader order start with the field) and place it with `align`. A click on the addon, except on a button inside it or on
 * a layer that a button of the addon opened (it lies in a portal), moves the focus into the field.
 */
function InputGroupAddon({className, align, onClick, ...props}: InputGroupAddonProps) {
	const place = align ?? "inline-start";
	function handleClick(event: MouseEvent<HTMLDivElement>) {
		onClick?.(event);
		if (event.defaultPrevented) return;
		const target = event.target as HTMLElement;
		// React bubbles a click out of a portal: a layer opened from the addon (a menu, a popover, a tooltip) lies in the page,
		// not in the addon, and a click in it must not pull the focus into the field.
		if (!event.currentTarget.contains(target)) return;
		if (target.closest("button")) return;
		event.currentTarget.parentElement?.querySelector<HTMLElement>(controlSelector)?.focus();
	}
	return (
		<div
			role="group"
			data-slot="input-group-addon"
			data-align={place}
			className={cn(styles.addon, alignClass[place], className)}
			onClick={handleClick}
			{...props}
		/>
	);
}

/** A `Button` made small enough for the group: ghost and `xs` unless told otherwise, `type="button"`. */
function InputGroupButton({
	className,
	type = "button",
	variant = "ghost",
	size = "xs",
	...props
}: InputGroupButtonProps) {
	return (
		<Button
			type={type}
			data-size={size}
			variant={variant}
			size={size ?? "xs"}
			className={mergeClassName(styles.button, className)}
			{...props}
		/>
	);
}

function InputGroupText({className, ...props}: InputGroupTextProps) {
	return <span data-slot="input-group-text" className={cn(styles.text, className)} {...props} />;
}

/** An `Input` without its own frame. `data-slot="input-group-control"` is what the group's focus and invalid styles look for. */
function InputGroupInput({className, ...props}: InputGroupInputProps) {
	return (
		<Input
			data-slot="input-group-control"
			className={mergeClassName(styles.input, className)}
			{...props}
		/>
	);
}

/** A `Textarea` without its own frame, for the `block-start` and `block-end` addons. */
function InputGroupTextarea({className, ...props}: InputGroupTextareaProps) {
	return (
		<Textarea
			data-slot="input-group-control"
			className={cn(styles.input, styles.textarea, className)}
			{...props}
		/>
	);
}

export {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupText,
	InputGroupInput,
	InputGroupTextarea,
};

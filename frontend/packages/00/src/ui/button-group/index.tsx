/*
 * No "use client": `ButtonGroup` is a `<div>`, `ButtonGroupText` only runs `useRender` (it skips its hooks on the server)
 * and `ButtonGroupSeparator` is a Base UI Separator. `buttonGroupVariants` lives in a module without a directive.
 */
import type {ComponentProps} from "react";
import {mergeProps} from "@base-ui/react/merge-props";
import {useRender} from "@base-ui/react/use-render";
import {mergeClassName} from "../_internal";
import {cn} from "../../utils";
import {Separator, type SeparatorProps} from "../separator";
import styles from "./button-group.module.css";
import {
	buttonGroupVariants,
	type ButtonGroupOrientation,
	type ButtonGroupVariantProps,
} from "./variants";

export {buttonGroupVariants};
export type {ButtonGroupOrientation, ButtonGroupVariantProps};
export type ButtonGroupProps = ComponentProps<"div"> & ButtonGroupVariantProps;
export type ButtonGroupTextProps = useRender.ComponentProps<"div">;
export type ButtonGroupSeparatorProps = SeparatorProps;

/** Buttons (and fields) that belong together: the corners between neighbours are squared and the double border is dropped. */
function ButtonGroup({className, orientation, ...props}: ButtonGroupProps) {
	return (
		<div
			role="group"
			data-slot="button-group"
			data-orientation={orientation ?? "horizontal"}
			className={buttonGroupVariants({orientation, className})}
			{...props}
		/>
	);
}

/** A caption in the row of buttons ("https://", "Страница"). `render={<Label />}` makes it a label of the field next to it. */
function ButtonGroupText({className, render, ...props}: ButtonGroupTextProps) {
	return useRender({
		defaultTagName: "div",
		props: mergeProps<"div">({className: cn(styles.text, className)}, props),
		render,
		state: {slot: "button-group-text"},
	});
}

/** A line between two buttons. Outline buttons already have a border; filled ones need this. */
function ButtonGroupSeparator({
	className,
	orientation = "vertical",
	...props
}: ButtonGroupSeparatorProps) {
	return (
		<Separator
			data-slot="button-group-separator"
			orientation={orientation}
			className={mergeClassName(styles.separator, className)}
			{...props}
		/>
	);
}

export {ButtonGroup, ButtonGroupText, ButtonGroupSeparator};

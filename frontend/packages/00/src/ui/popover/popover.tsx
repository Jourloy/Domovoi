"use client";
import type {ComponentProps} from "react";
import {useDirection} from "@base-ui/react/direction-provider";
import {Popover as PopoverPrimitive} from "@base-ui/react/popover";
import {cn} from "../../utils";
import {mergeClassName, usePortalContainer} from "../_internal";
import styles from "./popover.module.css";

export type PopoverProps = PopoverPrimitive.Root.Props;
export type PopoverTriggerProps = PopoverPrimitive.Trigger.Props;
export type PopoverContentProps = PopoverPrimitive.Popup.Props &
	Pick<PopoverPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">;
export type PopoverHeaderProps = ComponentProps<"div">;
export type PopoverTitleProps = PopoverPrimitive.Title.Props;
export type PopoverDescriptionProps = PopoverPrimitive.Description.Props;

/** Groups the parts of a popover. Renders no element, so it takes no `data-slot`; it keeps Base UI's payload generics. */
const Popover = PopoverPrimitive.Root;

function PopoverTrigger(props: PopoverTriggerProps) {
	return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverContent({
	className,
	align = "center",
	alignOffset = 0,
	side = "bottom",
	sideOffset = 4,
	...props
}: PopoverContentProps) {
	const container = usePortalContainer();
	// Base UI turns inline-start / inline-end into left / right by DirectionProvider; the popup repeats that direction
	// so the enter and exit motion (shared popupMotion) can follow it.
	const direction = useDirection();
	return (
		<PopoverPrimitive.Portal container={container}>
			<PopoverPrimitive.Positioner
				align={align}
				alignOffset={alignOffset}
				side={side}
				sideOffset={sideOffset}
				className={styles.positioner}
			>
				<PopoverPrimitive.Popup
					data-slot="popover-content"
					data-direction={direction}
					className={mergeClassName(styles.content, className)}
					{...props}
				/>
			</PopoverPrimitive.Positioner>
		</PopoverPrimitive.Portal>
	);
}

function PopoverHeader({className, ...props}: PopoverHeaderProps) {
	return <div data-slot="popover-header" className={cn(styles.header, className)} {...props} />;
}

function PopoverTitle({className, ...props}: PopoverTitleProps) {
	return (
		<PopoverPrimitive.Title
			data-slot="popover-title"
			className={mergeClassName(styles.title, className)}
			{...props}
		/>
	);
}

function PopoverDescription({className, ...props}: PopoverDescriptionProps) {
	return (
		<PopoverPrimitive.Description
			data-slot="popover-description"
			className={mergeClassName(styles.description, className)}
			{...props}
		/>
	);
}

export {Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger};

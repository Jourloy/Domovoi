"use client";
import type {ComponentProps} from "react";
import {Select as SelectPrimitive} from "@base-ui/react/select";
import {CheckIcon, ChevronDownIcon, ChevronUpIcon} from "lucide-react";
import {mergeClassName, usePortalContainer} from "../_internal";
import styles from "./select.module.css";

export type SelectGroupProps = SelectPrimitive.Group.Props;
export type SelectValueProps = SelectPrimitive.Value.Props;
export type SelectTriggerProps = SelectPrimitive.Trigger.Props & {
	/** `sm` is a compact trigger (40 px, hit area 44) for toolbars and tables; `default` is the 48 px field. */
	size?: "sm" | "default";
};
export type SelectContentProps = SelectPrimitive.Popup.Props &
	Pick<
		SelectPrimitive.Positioner.Props,
		"align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger"
	>;
export type SelectLabelProps = SelectPrimitive.GroupLabel.Props;
export type SelectItemProps = SelectPrimitive.Item.Props;
export type SelectSeparatorProps = SelectPrimitive.Separator.Props;
export type SelectScrollUpButtonProps = ComponentProps<typeof SelectPrimitive.ScrollUpArrow>;
export type SelectScrollDownButtonProps = ComponentProps<typeof SelectPrimitive.ScrollDownArrow>;

/** The root renders no element, so it takes no `data-slot`; it keeps Base UI's value and multiple generics. */
const Select = SelectPrimitive.Root;

function SelectGroup({className, ...props}: SelectGroupProps) {
	return (
		<SelectPrimitive.Group
			data-slot="select-group"
			className={mergeClassName(styles.group, className)}
			{...props}
		/>
	);
}

function SelectValue({className, ...props}: SelectValueProps) {
	return (
		<SelectPrimitive.Value
			data-slot="select-value"
			className={mergeClassName(styles.value, className)}
			{...props}
		/>
	);
}

function SelectTrigger({className, size = "default", children, onKeyDown, ...props}: SelectTriggerProps) {
	return (
		<SelectPrimitive.Trigger
			data-slot="select-trigger"
			data-size={size}
			className={mergeClassName(styles.trigger, className)}
			onKeyDown={event => {
				onKeyDown?.(event);
				// Right after the list opens the focus can still be on the trigger: Escape then closes the list only (see SelectContent).
				if (event.key === "Escape" && event.currentTarget.hasAttribute("data-popup-open")) {
					event.nativeEvent.stopImmediatePropagation();
				}
			}}
			{...props}
		>
			{children}
			<SelectPrimitive.Icon className={styles.icon}>
				<ChevronDownIcon size={20} strokeWidth={1.5} aria-hidden="true" />
			</SelectPrimitive.Icon>
		</SelectPrimitive.Trigger>
	);
}

function SelectContent({
	className,
	children,
	side = "bottom",
	sideOffset = 4,
	align = "center",
	alignOffset = 0,
	alignItemWithTrigger = true,
	onKeyDown,
	...props
}: SelectContentProps) {
	const container = usePortalContainer();
	return (
		<SelectPrimitive.Portal container={container}>
			<SelectPrimitive.Positioner
				side={side}
				sideOffset={sideOffset}
				align={align}
				alignOffset={alignOffset}
				alignItemWithTrigger={alignItemWithTrigger}
				className={styles.positioner}
			>
				<SelectPrimitive.Popup
					data-slot="select-content"
					data-align-trigger={alignItemWithTrigger}
					className={mergeClassName(styles.content, className)}
					onKeyDown={event => {
						onKeyDown?.(event);
						// Base UI's Select is not a node of the floating tree, so a popover or dialog around it would hear the
						// same Escape on `document` and close too. The popup closes itself from this React handler, which runs
						// first; cutting the native event here leaves the outer layer open, as one Escape should.
						if (event.key === "Escape") event.nativeEvent.stopImmediatePropagation();
					}}
					{...props}
				>
					<SelectScrollUpButton />
					<SelectPrimitive.List className={styles.list}>{children}</SelectPrimitive.List>
					<SelectScrollDownButton />
				</SelectPrimitive.Popup>
			</SelectPrimitive.Positioner>
		</SelectPrimitive.Portal>
	);
}

function SelectLabel({className, ...props}: SelectLabelProps) {
	return (
		<SelectPrimitive.GroupLabel
			data-slot="select-label"
			className={mergeClassName(styles.label, className)}
			{...props}
		/>
	);
}

function SelectItem({className, children, ...props}: SelectItemProps) {
	return (
		<SelectPrimitive.Item
			data-slot="select-item"
			className={mergeClassName(styles.item, className)}
			{...props}
		>
			<SelectPrimitive.ItemText className={styles.itemText}>{children}</SelectPrimitive.ItemText>
			<SelectPrimitive.ItemIndicator className={styles.itemIndicator}>
				<CheckIcon size={20} strokeWidth={1.5} aria-hidden="true" />
			</SelectPrimitive.ItemIndicator>
		</SelectPrimitive.Item>
	);
}

function SelectSeparator({className, ...props}: SelectSeparatorProps) {
	return (
		<SelectPrimitive.Separator
			data-slot="select-separator"
			className={mergeClassName(styles.separator, className)}
			{...props}
		/>
	);
}

function SelectScrollUpButton({className, ...props}: SelectScrollUpButtonProps) {
	return (
		<SelectPrimitive.ScrollUpArrow
			data-slot="select-scroll-up-button"
			className={mergeClassName(`${styles.scrollButton} ${styles.scrollUp}`, className)}
			{...props}
		>
			<ChevronUpIcon size={16} strokeWidth={1.5} aria-hidden="true" />
		</SelectPrimitive.ScrollUpArrow>
	);
}

function SelectScrollDownButton({className, ...props}: SelectScrollDownButtonProps) {
	return (
		<SelectPrimitive.ScrollDownArrow
			data-slot="select-scroll-down-button"
			className={mergeClassName(`${styles.scrollButton} ${styles.scrollDown}`, className)}
			{...props}
		>
			<ChevronDownIcon size={16} strokeWidth={1.5} aria-hidden="true" />
		</SelectPrimitive.ScrollDownArrow>
	);
}

export {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectScrollDownButton,
	SelectScrollUpButton,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
};

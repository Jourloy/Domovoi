"use client";
import type {ComponentProps} from "react";
import {ContextMenu as ContextMenuPrimitive} from "@base-ui/react/context-menu";
import {useDirection} from "@base-ui/react/direction-provider";
import {ChevronRightIcon, CheckIcon} from "lucide-react";
import {cn} from "../../utils";
import {mergeClassName, usePortalContainer} from "../_internal";
import styles from "./context-menu.module.css";

export type ContextMenuProps = ContextMenuPrimitive.Root.Props;
export type ContextMenuPortalProps = ContextMenuPrimitive.Portal.Props;
export type ContextMenuTriggerProps = ContextMenuPrimitive.Trigger.Props;
export type ContextMenuContentProps = ContextMenuPrimitive.Popup.Props &
	Pick<ContextMenuPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">;
export type ContextMenuGroupProps = ContextMenuPrimitive.Group.Props;
export type ContextMenuLabelProps = ContextMenuPrimitive.GroupLabel.Props & {inset?: boolean};
export type ContextMenuItemProps = ContextMenuPrimitive.Item.Props & {
	inset?: boolean;
	variant?: "default" | "destructive";
};
export type ContextMenuSubProps = ContextMenuPrimitive.SubmenuRoot.Props;
export type ContextMenuSubTriggerProps = ContextMenuPrimitive.SubmenuTrigger.Props & {inset?: boolean};
export type ContextMenuSubContentProps = ContextMenuContentProps;
export type ContextMenuCheckboxItemProps = ContextMenuPrimitive.CheckboxItem.Props & {inset?: boolean};
export type ContextMenuRadioGroupProps = ContextMenuPrimitive.RadioGroup.Props;
export type ContextMenuRadioItemProps = ContextMenuPrimitive.RadioItem.Props & {inset?: boolean};
export type ContextMenuSeparatorProps = ContextMenuPrimitive.Separator.Props;
export type ContextMenuShortcutProps = ComponentProps<"span">;

/** Groups the parts of a context menu. Renders no element, so it takes no `data-slot`. */
const ContextMenu = ContextMenuPrimitive.Root;

/** Portal of a layer, for the shadcn composition around `ContextMenuSubContent`. Lands inside the nearest theme root. */
function ContextMenuPortal(props: ContextMenuPortalProps) {
	const container = usePortalContainer();
	return <ContextMenuPrimitive.Portal data-slot="context-menu-portal" container={container} {...props} />;
}

function ContextMenuTrigger({className, ...props}: ContextMenuTriggerProps) {
	return (
		<ContextMenuPrimitive.Trigger
			data-slot="context-menu-trigger"
			className={mergeClassName(styles.trigger, className)}
			{...props}
		/>
	);
}

function ContextMenuContent({
	className,
	align = "start",
	alignOffset = 4,
	side = "right",
	sideOffset = 0,
	...props
}: ContextMenuContentProps) {
	const container = usePortalContainer();
	// The direction Base UI places logical sides by (submenus open at inline-end), repeated for the shared motion.
	const direction = useDirection();
	return (
		<ContextMenuPrimitive.Portal container={container}>
			<ContextMenuPrimitive.Positioner
				className={styles.positioner}
				align={align}
				alignOffset={alignOffset}
				side={side}
				sideOffset={sideOffset}
			>
				<ContextMenuPrimitive.Popup
					data-slot="context-menu-content"
					data-direction={direction}
					className={mergeClassName(styles.content, className)}
					{...props}
				/>
			</ContextMenuPrimitive.Positioner>
		</ContextMenuPrimitive.Portal>
	);
}

function ContextMenuGroup(props: ContextMenuGroupProps) {
	return <ContextMenuPrimitive.Group data-slot="context-menu-group" {...props} />;
}

function ContextMenuLabel({className, inset, ...props}: ContextMenuLabelProps) {
	return (
		<ContextMenuPrimitive.GroupLabel
			data-slot="context-menu-label"
			data-inset={inset}
			className={mergeClassName(styles.label, className)}
			{...props}
		/>
	);
}

function ContextMenuItem({className, inset, variant = "default", ...props}: ContextMenuItemProps) {
	return (
		<ContextMenuPrimitive.Item
			data-slot="context-menu-item"
			data-inset={inset}
			data-variant={variant}
			className={mergeClassName(cn(styles.item, variant === "destructive" && styles.destructive), className)}
			{...props}
		/>
	);
}

function ContextMenuSub(props: ContextMenuSubProps) {
	return <ContextMenuPrimitive.SubmenuRoot data-slot="context-menu-sub" {...props} />;
}

function ContextMenuSubTrigger({className, inset, children, ...props}: ContextMenuSubTriggerProps) {
	return (
		<ContextMenuPrimitive.SubmenuTrigger
			data-slot="context-menu-sub-trigger"
			data-inset={inset}
			className={mergeClassName(styles.subTrigger, className)}
			{...props}
		>
			{children}
			<ChevronRightIcon className={styles.chevron} strokeWidth={1.5} aria-hidden="true" />
		</ContextMenuPrimitive.SubmenuTrigger>
	);
}

function ContextMenuSubContent({
	className,
	side = "inline-end",
	alignOffset = -7,
	...props
}: ContextMenuSubContentProps) {
	return (
		<ContextMenuContent
			data-slot="context-menu-sub-content"
			className={mergeClassName(styles.subContent, className)}
			side={side}
			alignOffset={alignOffset}
			{...props}
		/>
	);
}

function ContextMenuCheckboxItem({className, children, checked, inset, ...props}: ContextMenuCheckboxItemProps) {
	return (
		<ContextMenuPrimitive.CheckboxItem
			data-slot="context-menu-checkbox-item"
			data-inset={inset}
			className={mergeClassName(styles.selectItem, className)}
			checked={checked}
			{...props}
		>
			<span className={styles.indicator} data-slot="context-menu-checkbox-item-indicator">
				<ContextMenuPrimitive.CheckboxItemIndicator>
					<CheckIcon strokeWidth={1.5} aria-hidden="true" />
				</ContextMenuPrimitive.CheckboxItemIndicator>
			</span>
			{children}
		</ContextMenuPrimitive.CheckboxItem>
	);
}

function ContextMenuRadioGroup(props: ContextMenuRadioGroupProps) {
	return <ContextMenuPrimitive.RadioGroup data-slot="context-menu-radio-group" {...props} />;
}

function ContextMenuRadioItem({className, children, inset, ...props}: ContextMenuRadioItemProps) {
	return (
		<ContextMenuPrimitive.RadioItem
			data-slot="context-menu-radio-item"
			data-inset={inset}
			className={mergeClassName(styles.selectItem, className)}
			{...props}
		>
			<span className={styles.indicator} data-slot="context-menu-radio-item-indicator">
				<ContextMenuPrimitive.RadioItemIndicator className={styles.dot} />
			</span>
			{children}
		</ContextMenuPrimitive.RadioItem>
	);
}

function ContextMenuSeparator({className, ...props}: ContextMenuSeparatorProps) {
	return (
		<ContextMenuPrimitive.Separator
			data-slot="context-menu-separator"
			className={mergeClassName(styles.separator, className)}
			{...props}
		/>
	);
}

function ContextMenuShortcut({className, ...props}: ContextMenuShortcutProps) {
	return <span data-slot="context-menu-shortcut" className={cn(styles.shortcut, className)} {...props} />;
}

export {
	ContextMenu,
	ContextMenuTrigger,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuCheckboxItem,
	ContextMenuRadioItem,
	ContextMenuLabel,
	ContextMenuSeparator,
	ContextMenuShortcut,
	ContextMenuGroup,
	ContextMenuPortal,
	ContextMenuSub,
	ContextMenuSubContent,
	ContextMenuSubTrigger,
	ContextMenuRadioGroup,
};

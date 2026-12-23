"use client";
import type {ComponentProps} from "react";
import {useDirection} from "@base-ui/react/direction-provider";
import {Menu as MenuPrimitive} from "@base-ui/react/menu";
import {ChevronRightIcon, CheckIcon} from "lucide-react";
import {cn} from "../../utils";
import {mergeClassName, usePortalContainer} from "../_internal";
import styles from "./dropdown-menu.module.css";

export type DropdownMenuProps = MenuPrimitive.Root.Props;
export type DropdownMenuPortalProps = MenuPrimitive.Portal.Props;
export type DropdownMenuTriggerProps = MenuPrimitive.Trigger.Props;
export type DropdownMenuContentProps = MenuPrimitive.Popup.Props &
	Pick<MenuPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">;
export type DropdownMenuGroupProps = MenuPrimitive.Group.Props;
export type DropdownMenuLabelProps = MenuPrimitive.GroupLabel.Props & {inset?: boolean};
export type DropdownMenuItemProps = MenuPrimitive.Item.Props & {
	inset?: boolean;
	variant?: "default" | "destructive";
};
export type DropdownMenuLinkItemProps = MenuPrimitive.LinkItem.Props & {inset?: boolean};
export type DropdownMenuSubProps = MenuPrimitive.SubmenuRoot.Props;
export type DropdownMenuSubTriggerProps = MenuPrimitive.SubmenuTrigger.Props & {inset?: boolean};
export type DropdownMenuSubContentProps = DropdownMenuContentProps;
export type DropdownMenuCheckboxItemProps = MenuPrimitive.CheckboxItem.Props & {inset?: boolean};
export type DropdownMenuRadioGroupProps = MenuPrimitive.RadioGroup.Props;
export type DropdownMenuRadioItemProps = MenuPrimitive.RadioItem.Props & {inset?: boolean};
export type DropdownMenuSeparatorProps = MenuPrimitive.Separator.Props;
export type DropdownMenuShortcutProps = ComponentProps<"span">;

/** Groups the parts of a menu. Renders no element, so it takes no `data-slot`; it keeps Base UI's payload generics. */
const DropdownMenu = MenuPrimitive.Root;

/**
 * Portal of a layer. The content parts already carry their own portal; this one is for the shadcn composition
 * `<DropdownMenuPortal><DropdownMenuSubContent/></DropdownMenuPortal>`. It lands inside the root of the nearest theme.
 */
function DropdownMenuPortal(props: DropdownMenuPortalProps) {
	const container = usePortalContainer();
	return <MenuPrimitive.Portal data-slot="dropdown-menu-portal" container={container} {...props} />;
}

function DropdownMenuTrigger(props: DropdownMenuTriggerProps) {
	return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

function DropdownMenuContent({
	align = "start",
	alignOffset = 0,
	side = "bottom",
	sideOffset = 4,
	className,
	...props
}: DropdownMenuContentProps) {
	const container = usePortalContainer();
	// The direction Base UI places logical sides by (submenus open at inline-end), repeated for the shared motion.
	const direction = useDirection();
	return (
		<MenuPrimitive.Portal container={container}>
			<MenuPrimitive.Positioner
				className={styles.positioner}
				align={align}
				alignOffset={alignOffset}
				side={side}
				sideOffset={sideOffset}
			>
				<MenuPrimitive.Popup
					data-slot="dropdown-menu-content"
					data-direction={direction}
					className={mergeClassName(styles.content, className)}
					{...props}
				/>
			</MenuPrimitive.Positioner>
		</MenuPrimitive.Portal>
	);
}

function DropdownMenuGroup(props: DropdownMenuGroupProps) {
	return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />;
}

function DropdownMenuLabel({className, inset, ...props}: DropdownMenuLabelProps) {
	return (
		<MenuPrimitive.GroupLabel
			data-slot="dropdown-menu-label"
			data-inset={inset}
			className={mergeClassName(styles.label, className)}
			{...props}
		/>
	);
}

function DropdownMenuItem({className, inset, variant = "default", ...props}: DropdownMenuItemProps) {
	return (
		<MenuPrimitive.Item
			data-slot="dropdown-menu-item"
			data-inset={inset}
			data-variant={variant}
			className={mergeClassName(cn(styles.item, variant === "destructive" && styles.destructive), className)}
			{...props}
		/>
	);
}

/** A menu row that navigates: renders an `<a>`. Pass `render={<Link href="/…" />}` for client routing. Not in shadcn. */
function DropdownMenuLinkItem({className, inset, ...props}: DropdownMenuLinkItemProps) {
	return (
		<MenuPrimitive.LinkItem
			data-slot="dropdown-menu-link-item"
			data-inset={inset}
			className={mergeClassName(styles.item, className)}
			{...props}
		/>
	);
}

function DropdownMenuSub(props: DropdownMenuSubProps) {
	return <MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props} />;
}

function DropdownMenuSubTrigger({className, inset, children, ...props}: DropdownMenuSubTriggerProps) {
	return (
		<MenuPrimitive.SubmenuTrigger
			data-slot="dropdown-menu-sub-trigger"
			data-inset={inset}
			className={mergeClassName(styles.subTrigger, className)}
			{...props}
		>
			{children}
			<ChevronRightIcon className={styles.chevron} strokeWidth={1.5} aria-hidden="true" />
		</MenuPrimitive.SubmenuTrigger>
	);
}

function DropdownMenuSubContent({
	align = "start",
	alignOffset = -7,
	side = "inline-end",
	sideOffset = 0,
	className,
	...props
}: DropdownMenuSubContentProps) {
	return (
		<DropdownMenuContent
			data-slot="dropdown-menu-sub-content"
			className={mergeClassName(styles.subContent, className)}
			align={align}
			alignOffset={alignOffset}
			side={side}
			sideOffset={sideOffset}
			{...props}
		/>
	);
}

function DropdownMenuCheckboxItem({className, children, checked, inset, ...props}: DropdownMenuCheckboxItemProps) {
	return (
		<MenuPrimitive.CheckboxItem
			data-slot="dropdown-menu-checkbox-item"
			data-inset={inset}
			className={mergeClassName(styles.selectItem, className)}
			checked={checked}
			{...props}
		>
			<span className={styles.indicator} data-slot="dropdown-menu-checkbox-item-indicator">
				<MenuPrimitive.CheckboxItemIndicator>
					<CheckIcon strokeWidth={1.5} aria-hidden="true" />
				</MenuPrimitive.CheckboxItemIndicator>
			</span>
			{children}
		</MenuPrimitive.CheckboxItem>
	);
}

function DropdownMenuRadioGroup(props: DropdownMenuRadioGroupProps) {
	return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}

function DropdownMenuRadioItem({className, children, inset, ...props}: DropdownMenuRadioItemProps) {
	return (
		<MenuPrimitive.RadioItem
			data-slot="dropdown-menu-radio-item"
			data-inset={inset}
			className={mergeClassName(styles.selectItem, className)}
			{...props}
		>
			<span className={styles.indicator} data-slot="dropdown-menu-radio-item-indicator">
				<MenuPrimitive.RadioItemIndicator className={styles.dot} />
			</span>
			{children}
		</MenuPrimitive.RadioItem>
	);
}

function DropdownMenuSeparator({className, ...props}: DropdownMenuSeparatorProps) {
	return (
		<MenuPrimitive.Separator
			data-slot="dropdown-menu-separator"
			className={mergeClassName(styles.separator, className)}
			{...props}
		/>
	);
}

function DropdownMenuShortcut({className, ...props}: DropdownMenuShortcutProps) {
	return <span data-slot="dropdown-menu-shortcut" className={cn(styles.shortcut, className)} {...props} />;
}

export {
	DropdownMenu,
	DropdownMenuPortal,
	DropdownMenuTrigger,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuLabel,
	DropdownMenuItem,
	DropdownMenuLinkItem,
	DropdownMenuCheckboxItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuSub,
	DropdownMenuSubTrigger,
	DropdownMenuSubContent,
};

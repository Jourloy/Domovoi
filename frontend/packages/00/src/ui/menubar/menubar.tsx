"use client";
import {Menu as MenuPrimitive} from "@base-ui/react/menu";
import {Menubar as MenubarPrimitive} from "@base-ui/react/menubar";
import {CheckIcon} from "lucide-react";
import {mergeClassName} from "../_internal";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuPortal,
	DropdownMenuRadioGroup,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
	type DropdownMenuContentProps,
	type DropdownMenuGroupProps,
	type DropdownMenuItemProps,
	type DropdownMenuLabelProps,
	type DropdownMenuPortalProps,
	type DropdownMenuRadioGroupProps,
	type DropdownMenuSeparatorProps,
	type DropdownMenuShortcutProps,
	type DropdownMenuSubContentProps,
	type DropdownMenuSubProps,
	type DropdownMenuSubTriggerProps,
	type DropdownMenuTriggerProps,
} from "../dropdown-menu";
import styles from "./menubar.module.css";

export type MenubarProps = MenubarPrimitive.Props;
export type MenubarMenuProps = MenuPrimitive.Root.Props;
export type MenubarGroupProps = DropdownMenuGroupProps;
export type MenubarPortalProps = DropdownMenuPortalProps;
export type MenubarTriggerProps = DropdownMenuTriggerProps;
export type MenubarContentProps = DropdownMenuContentProps;
export type MenubarItemProps = DropdownMenuItemProps;
export type MenubarCheckboxItemProps = MenuPrimitive.CheckboxItem.Props & {inset?: boolean};
export type MenubarRadioGroupProps = DropdownMenuRadioGroupProps;
export type MenubarRadioItemProps = MenuPrimitive.RadioItem.Props & {inset?: boolean};
export type MenubarLabelProps = DropdownMenuLabelProps;
export type MenubarSeparatorProps = DropdownMenuSeparatorProps;
export type MenubarShortcutProps = DropdownMenuShortcutProps;
export type MenubarSubProps = DropdownMenuSubProps;
export type MenubarSubTriggerProps = DropdownMenuSubTriggerProps;
export type MenubarSubContentProps = DropdownMenuSubContentProps;

function Menubar({className, ...props}: MenubarProps) {
	return (
		<MenubarPrimitive
			data-slot="menubar"
			className={mergeClassName(styles.root, className)}
			{...props}
		/>
	);
}

/** One menu of the bar: a trigger and its content. Renders no element, so it takes no `data-slot`. */
const MenubarMenu = DropdownMenu;

function MenubarGroup(props: MenubarGroupProps) {
	return <DropdownMenuGroup data-slot="menubar-group" {...props} />;
}

function MenubarPortal(props: MenubarPortalProps) {
	return <DropdownMenuPortal data-slot="menubar-portal" {...props} />;
}

function MenubarTrigger({className, ...props}: MenubarTriggerProps) {
	return (
		<DropdownMenuTrigger
			data-slot="menubar-trigger"
			className={mergeClassName(styles.trigger, className)}
			{...props}
		/>
	);
}

function MenubarContent({
	className,
	align = "start",
	alignOffset = -4,
	sideOffset = 8,
	...props
}: MenubarContentProps) {
	return (
		<DropdownMenuContent
			data-slot="menubar-content"
			align={align}
			alignOffset={alignOffset}
			sideOffset={sideOffset}
			className={mergeClassName(styles.content, className)}
			{...props}
		/>
	);
}

function MenubarItem({inset, variant = "default", ...props}: MenubarItemProps) {
	return <DropdownMenuItem data-slot="menubar-item" inset={inset} variant={variant} {...props} />;
}

function MenubarCheckboxItem({className, children, checked, inset, ...props}: MenubarCheckboxItemProps) {
	return (
		<MenuPrimitive.CheckboxItem
			data-slot="menubar-checkbox-item"
			data-inset={inset}
			className={mergeClassName(styles.selectItem, className)}
			checked={checked}
			{...props}
		>
			<span className={styles.indicator} data-slot="menubar-checkbox-item-indicator">
				<MenuPrimitive.CheckboxItemIndicator>
					<CheckIcon strokeWidth={1.5} aria-hidden="true" />
				</MenuPrimitive.CheckboxItemIndicator>
			</span>
			{children}
		</MenuPrimitive.CheckboxItem>
	);
}

function MenubarRadioGroup(props: MenubarRadioGroupProps) {
	return <DropdownMenuRadioGroup data-slot="menubar-radio-group" {...props} />;
}

function MenubarRadioItem({className, children, inset, ...props}: MenubarRadioItemProps) {
	return (
		<MenuPrimitive.RadioItem
			data-slot="menubar-radio-item"
			data-inset={inset}
			className={mergeClassName(styles.selectItem, className)}
			{...props}
		>
			<span className={styles.indicator} data-slot="menubar-radio-item-indicator">
				<MenuPrimitive.RadioItemIndicator className={styles.dot} />
			</span>
			{children}
		</MenuPrimitive.RadioItem>
	);
}

function MenubarLabel({inset, ...props}: MenubarLabelProps) {
	return <DropdownMenuLabel data-slot="menubar-label" inset={inset} {...props} />;
}

function MenubarSeparator(props: MenubarSeparatorProps) {
	return <DropdownMenuSeparator data-slot="menubar-separator" {...props} />;
}

function MenubarShortcut(props: MenubarShortcutProps) {
	return <DropdownMenuShortcut data-slot="menubar-shortcut" {...props} />;
}

function MenubarSub(props: MenubarSubProps) {
	return <DropdownMenuSub data-slot="menubar-sub" {...props} />;
}

function MenubarSubTrigger({inset, ...props}: MenubarSubTriggerProps) {
	return <DropdownMenuSubTrigger data-slot="menubar-sub-trigger" inset={inset} {...props} />;
}

function MenubarSubContent(props: MenubarSubContentProps) {
	return <DropdownMenuSubContent data-slot="menubar-sub-content" {...props} />;
}

export {
	Menubar,
	MenubarPortal,
	MenubarMenu,
	MenubarTrigger,
	MenubarContent,
	MenubarGroup,
	MenubarSeparator,
	MenubarLabel,
	MenubarItem,
	MenubarShortcut,
	MenubarCheckboxItem,
	MenubarRadioGroup,
	MenubarRadioItem,
	MenubarSub,
	MenubarSubTrigger,
	MenubarSubContent,
};

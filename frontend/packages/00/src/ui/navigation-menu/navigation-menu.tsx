"use client";
import type {ComponentPropsWithRef} from "react";
import {NavigationMenu as NavigationMenuPrimitive} from "@base-ui/react/navigation-menu";
import {ChevronDownIcon} from "lucide-react";
import {mergeClassName, usePortalContainer} from "../_internal";
import {navigationMenuTriggerStyle} from "./variants";
import styles from "./navigation-menu.module.css";

export type NavigationMenuProps = NavigationMenuPrimitive.Root.Props &
	Pick<NavigationMenuPrimitive.Positioner.Props, "align">;
export type NavigationMenuListProps = ComponentPropsWithRef<typeof NavigationMenuPrimitive.List>;
export type NavigationMenuItemProps = ComponentPropsWithRef<typeof NavigationMenuPrimitive.Item>;
export type NavigationMenuTriggerProps = NavigationMenuPrimitive.Trigger.Props;
export type NavigationMenuContentProps = NavigationMenuPrimitive.Content.Props;
export type NavigationMenuPositionerProps = NavigationMenuPrimitive.Positioner.Props;
export type NavigationMenuLinkProps = NavigationMenuPrimitive.Link.Props;
export type NavigationMenuIndicatorProps = ComponentPropsWithRef<typeof NavigationMenuPrimitive.Icon>;

/**
 * The bar. Like in shadcn, it renders the shared popup (`NavigationMenuPositioner`) after its children, so the content
 * of every item opens in one panel that changes size and position from item to item. `align` is passed to it.
 */
function NavigationMenu({align = "start", className, children, ...props}: NavigationMenuProps) {
	return (
		<NavigationMenuPrimitive.Root
			data-slot="navigation-menu"
			className={mergeClassName(styles.root, className)}
			{...props}
		>
			{children}
			<NavigationMenuPositioner align={align} />
		</NavigationMenuPrimitive.Root>
	);
}

function NavigationMenuList({className, ...props}: NavigationMenuListProps) {
	return (
		<NavigationMenuPrimitive.List
			data-slot="navigation-menu-list"
			className={mergeClassName(styles.list, className)}
			{...props}
		/>
	);
}

function NavigationMenuItem({className, ...props}: NavigationMenuItemProps) {
	return (
		<NavigationMenuPrimitive.Item
			data-slot="navigation-menu-item"
			className={mergeClassName(styles.item, className)}
			{...props}
		/>
	);
}

function NavigationMenuTrigger({className, children, ...props}: NavigationMenuTriggerProps) {
	return (
		<NavigationMenuPrimitive.Trigger
			data-slot="navigation-menu-trigger"
			className={mergeClassName(navigationMenuTriggerStyle(), className)}
			{...props}
		>
			{children}
			<ChevronDownIcon className={styles.chevron} strokeWidth={1.5} aria-hidden="true" />
		</NavigationMenuPrimitive.Trigger>
	);
}

function NavigationMenuContent({className, ...props}: NavigationMenuContentProps) {
	return (
		<NavigationMenuPrimitive.Content
			data-slot="navigation-menu-content"
			className={mergeClassName(styles.content, className)}
			{...props}
		/>
	);
}

/** The shared panel: portal, positioner, popup and the viewport that holds the active item's content. */
function NavigationMenuPositioner({
	className,
	side = "bottom",
	sideOffset = 8,
	align = "start",
	alignOffset = 0,
	collisionPadding = 16,
	...props
}: NavigationMenuPositionerProps) {
	const container = usePortalContainer();
	return (
		<NavigationMenuPrimitive.Portal container={container}>
			<NavigationMenuPrimitive.Positioner
				side={side}
				sideOffset={sideOffset}
				align={align}
				alignOffset={alignOffset}
				collisionPadding={collisionPadding}
				className={mergeClassName(styles.positioner, className)}
				{...props}
			>
				<NavigationMenuPrimitive.Popup data-slot="navigation-menu-popup" className={styles.popup}>
					<NavigationMenuPrimitive.Viewport data-slot="navigation-menu-viewport" className={styles.viewport} />
				</NavigationMenuPrimitive.Popup>
			</NavigationMenuPrimitive.Positioner>
		</NavigationMenuPrimitive.Portal>
	);
}

/** A link inside the content, or a top-level link of the bar (give it `navigationMenuTriggerStyle()`). */
function NavigationMenuLink({className, ...props}: NavigationMenuLinkProps) {
	return (
		<NavigationMenuPrimitive.Link
			data-slot="navigation-menu-link"
			className={mergeClassName(styles.link, className)}
			{...props}
		/>
	);
}

/**
 * A mark that appears under the open item. Base UI's `Icon` reads the item it sits in, so place it inside
 * `NavigationMenuItem`, after the trigger.
 */
function NavigationMenuIndicator({className, ...props}: NavigationMenuIndicatorProps) {
	return (
		<NavigationMenuPrimitive.Icon
			data-slot="navigation-menu-indicator"
			className={mergeClassName(styles.indicator, className)}
			{...props}
		>
			<span className={styles.indicatorBar} />
		</NavigationMenuPrimitive.Icon>
	);
}

export {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuIndicator,
	NavigationMenuItem,
	NavigationMenuLink,
	NavigationMenuList,
	NavigationMenuTrigger,
	navigationMenuTriggerStyle,
	NavigationMenuPositioner,
};

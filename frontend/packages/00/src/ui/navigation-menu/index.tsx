/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `navigation-menu.tsx`, a client
 * module because it reads the portal container of the theme, and `navigationMenuTriggerStyle` lives in `variants.ts`
 * so a Server Component can call it.
 */
export {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuIndicator,
	NavigationMenuItem,
	NavigationMenuLink,
	NavigationMenuList,
	NavigationMenuTrigger,
	NavigationMenuPositioner,
} from "./navigation-menu";
export type {
	NavigationMenuProps,
	NavigationMenuListProps,
	NavigationMenuItemProps,
	NavigationMenuTriggerProps,
	NavigationMenuContentProps,
	NavigationMenuPositionerProps,
	NavigationMenuLinkProps,
	NavigationMenuIndicatorProps,
} from "./navigation-menu";
export {navigationMenuTriggerStyle} from "./variants";

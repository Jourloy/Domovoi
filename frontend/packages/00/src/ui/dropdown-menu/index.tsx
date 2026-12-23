/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `dropdown-menu.tsx`, which is a client
 * module because it reads the portal container of the theme.
 */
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
} from "./dropdown-menu";
export type {
	DropdownMenuProps,
	DropdownMenuPortalProps,
	DropdownMenuTriggerProps,
	DropdownMenuContentProps,
	DropdownMenuGroupProps,
	DropdownMenuLabelProps,
	DropdownMenuItemProps,
	DropdownMenuLinkItemProps,
	DropdownMenuSubProps,
	DropdownMenuSubTriggerProps,
	DropdownMenuSubContentProps,
	DropdownMenuCheckboxItemProps,
	DropdownMenuRadioGroupProps,
	DropdownMenuRadioItemProps,
	DropdownMenuSeparatorProps,
	DropdownMenuShortcutProps,
} from "./dropdown-menu";

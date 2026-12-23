/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `context-menu.tsx`, which is a client
 * module because it reads the portal container of the theme.
 */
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
} from "./context-menu";
export type {
	ContextMenuProps,
	ContextMenuPortalProps,
	ContextMenuTriggerProps,
	ContextMenuContentProps,
	ContextMenuGroupProps,
	ContextMenuLabelProps,
	ContextMenuItemProps,
	ContextMenuSubProps,
	ContextMenuSubTriggerProps,
	ContextMenuSubContentProps,
	ContextMenuCheckboxItemProps,
	ContextMenuRadioGroupProps,
	ContextMenuRadioItemProps,
	ContextMenuSeparatorProps,
	ContextMenuShortcutProps,
} from "./context-menu";

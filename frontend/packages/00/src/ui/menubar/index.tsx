/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `menubar.tsx`, a client module
 * (it builds on the client parts of `dropdown-menu`).
 */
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
} from "./menubar";
export type {
	MenubarProps,
	MenubarMenuProps,
	MenubarGroupProps,
	MenubarPortalProps,
	MenubarTriggerProps,
	MenubarContentProps,
	MenubarItemProps,
	MenubarCheckboxItemProps,
	MenubarRadioGroupProps,
	MenubarRadioItemProps,
	MenubarLabelProps,
	MenubarSeparatorProps,
	MenubarShortcutProps,
	MenubarSubProps,
	MenubarSubTriggerProps,
	MenubarSubContentProps,
} from "./menubar";

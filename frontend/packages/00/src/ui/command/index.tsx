/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./command`, which carries the
 * directive because `Command` tracks the input modality and `CommandDialog` renders the client `Dialog`.
 */
export {
	Command,
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	CommandShortcut,
} from "./command";
export type {
	CommandDialogProps,
	CommandEmptyProps,
	CommandGroupProps,
	CommandInputProps,
	CommandItemProps,
	CommandListProps,
	CommandProps,
	CommandSeparatorProps,
	CommandShortcutProps,
} from "./command";

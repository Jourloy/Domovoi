/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./select`, which carries the
 * directive because `SelectContent` reads the portal container (a hook).
 */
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
} from "./select";
export type {
	SelectContentProps,
	SelectGroupProps,
	SelectItemProps,
	SelectLabelProps,
	SelectScrollDownButtonProps,
	SelectScrollUpButtonProps,
	SelectSeparatorProps,
	SelectTriggerProps,
	SelectValueProps,
} from "./select";

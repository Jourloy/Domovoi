/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./popover`, which carries the
 * directive because `PopoverContent` reads the portal container (a hook).
 */
export {
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
} from "./popover";
export type {
	PopoverContentProps,
	PopoverDescriptionProps,
	PopoverHeaderProps,
	PopoverProps,
	PopoverTitleProps,
	PopoverTriggerProps,
} from "./popover";

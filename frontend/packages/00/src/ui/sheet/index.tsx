/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./sheet`, which carries the
 * directive because the portal reads the portal container (a hook).
 */
export {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "./sheet";
export type {
	SheetCloseProps,
	SheetContentProps,
	SheetDescriptionProps,
	SheetFooterProps,
	SheetHeaderProps,
	SheetProps,
	SheetSide,
	SheetTitleProps,
	SheetTriggerProps,
} from "./sheet";

/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./dialog`, which carries the
 * directive because `DialogPortal` reads the portal container (a hook).
 */
export {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogOverlay,
	DialogPortal,
	DialogTitle,
	DialogTrigger,
} from "./dialog";
export type {
	DialogCloseProps,
	DialogContentProps,
	DialogDescriptionProps,
	DialogFooterProps,
	DialogHeaderProps,
	DialogOverlayProps,
	DialogPortalProps,
	DialogProps,
	DialogTitleProps,
	DialogTriggerProps,
} from "./dialog";

/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./alert-dialog`, which carries the
 * directive because `AlertDialogPortal` reads the portal container (a hook).
 */
export {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogMedia,
	AlertDialogOverlay,
	AlertDialogPortal,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "./alert-dialog";
export type {
	AlertDialogActionProps,
	AlertDialogCancelProps,
	AlertDialogContentProps,
	AlertDialogDescriptionProps,
	AlertDialogFooterProps,
	AlertDialogHeaderProps,
	AlertDialogMediaProps,
	AlertDialogOverlayProps,
	AlertDialogPortalProps,
	AlertDialogProps,
	AlertDialogSize,
	AlertDialogTitleProps,
	AlertDialogTriggerProps,
} from "./alert-dialog";

/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./drawer`, which carries the
 * directive because the drawer shares its direction, modality and snap points through a context.
 */
export {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerFooter,
	DrawerHeader,
	DrawerOverlay,
	DrawerPortal,
	DrawerSwipeHandle,
	DrawerTitle,
	DrawerTrigger,
} from "./drawer";
export type {
	DrawerCloseProps,
	DrawerContentProps,
	DrawerDescriptionProps,
	DrawerFooterProps,
	DrawerHeaderProps,
	DrawerOverlayProps,
	DrawerPortalProps,
	DrawerProps,
	DrawerSwipeHandleProps,
	DrawerTitleProps,
	DrawerTriggerProps,
} from "./drawer";

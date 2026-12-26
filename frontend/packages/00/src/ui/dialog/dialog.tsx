"use client";
import type {ComponentProps} from "react";
import {Dialog as DialogPrimitive} from "@base-ui/react/dialog";
import {XIcon} from "lucide-react";
import {cn} from "../../utils";
import {mergeClassName, usePortalContainer} from "../_internal";
import {Button} from "../button";
import styles from "./dialog.module.css";
import {uiText} from "../../locale";

export type DialogProps = DialogPrimitive.Root.Props;
export type DialogTriggerProps = DialogPrimitive.Trigger.Props;
export type DialogPortalProps = DialogPrimitive.Portal.Props;
export type DialogCloseProps = DialogPrimitive.Close.Props;
export type DialogOverlayProps = DialogPrimitive.Backdrop.Props;
export type DialogContentProps = DialogPrimitive.Popup.Props & {
	/** Draws the close button in the corner. Default `true`. */
	showCloseButton?: boolean;
	/** Accessible name of the corner close button. Default «Закрыть». */
	closeLabel?: string;
};
export type DialogHeaderProps = ComponentProps<"div">;
export type DialogFooterProps = ComponentProps<"div"> & {
	/** Adds an outline «Закрыть» button after the children. Default `false`. */
	showCloseButton?: boolean;
	/** Text of that button. Default «Закрыть». */
	closeLabel?: string;
};
export type DialogTitleProps = DialogPrimitive.Title.Props;
export type DialogDescriptionProps = DialogPrimitive.Description.Props;

/** Groups the parts of a dialog. Renders no element, so it takes no `data-slot`; it keeps Base UI's payload generics. */
const Dialog = DialogPrimitive.Root;

function DialogTrigger(props: DialogTriggerProps) {
	return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

/** Renders into the root of the nearest `AtmosphereTheme`, so the dialog sees the theme's `--a00-*` overrides. */
function DialogPortal(props: DialogPortalProps) {
	const container = usePortalContainer();
	return <DialogPrimitive.Portal data-slot="dialog-portal" container={container} {...props} />;
}

function DialogClose(props: DialogCloseProps) {
	return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({className, ...props}: DialogOverlayProps) {
	return (
		<DialogPrimitive.Backdrop
			data-slot="dialog-overlay"
			className={mergeClassName(styles.overlay, className)}
			{...props}
		/>
	);
}

function DialogContent({
	className,
	children,
	showCloseButton = true,
	closeLabel = uiText("Закрыть"),
	...props
}: DialogContentProps) {
	return (
		<DialogPortal>
			<DialogOverlay />
			<DialogPrimitive.Popup
				data-slot="dialog-content"
				className={mergeClassName(styles.content, className)}
				{...props}
			>
				{children}
				{showCloseButton ? (
					<DialogPrimitive.Close
						data-slot="dialog-close"
						aria-label={closeLabel}
						render={<Button variant="ghost" size="icon-sm" className={styles.close} />}
					>
						<XIcon strokeWidth={1.5} aria-hidden="true" />
					</DialogPrimitive.Close>
				) : null}
			</DialogPrimitive.Popup>
		</DialogPortal>
	);
}

function DialogHeader({className, ...props}: DialogHeaderProps) {
	return <div data-slot="dialog-header" className={cn(styles.header, className)} {...props} />;
}

function DialogFooter({
	className,
	showCloseButton = false,
	closeLabel = uiText("Закрыть"),
	children,
	...props
}: DialogFooterProps) {
	return (
		<div data-slot="dialog-footer" className={cn(styles.footer, className)} {...props}>
			{children}
			{showCloseButton ? (
				<DialogPrimitive.Close render={<Button variant="outline" />}>{closeLabel}</DialogPrimitive.Close>
			) : null}
		</div>
	);
}

function DialogTitle({className, ...props}: DialogTitleProps) {
	return (
		<DialogPrimitive.Title
			data-slot="dialog-title"
			className={mergeClassName(styles.title, className)}
			{...props}
		/>
	);
}

function DialogDescription({className, ...props}: DialogDescriptionProps) {
	return (
		<DialogPrimitive.Description
			data-slot="dialog-description"
			className={mergeClassName(styles.description, className)}
			{...props}
		/>
	);
}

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
};

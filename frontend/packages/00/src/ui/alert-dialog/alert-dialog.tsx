"use client";
import {useCallback, useRef, type ComponentProps} from "react";
import {AlertDialog as AlertDialogPrimitive} from "@base-ui/react/alert-dialog";
import {cn} from "../../utils";
import {mergeClassName, usePortalContainer} from "../_internal";
import {Button, type ButtonProps} from "../button";
import styles from "./alert-dialog.module.css";

export type AlertDialogSize = "default" | "sm";

export type AlertDialogProps = AlertDialogPrimitive.Root.Props;
export type AlertDialogTriggerProps = AlertDialogPrimitive.Trigger.Props;
export type AlertDialogPortalProps = AlertDialogPrimitive.Portal.Props;
export type AlertDialogOverlayProps = AlertDialogPrimitive.Backdrop.Props;
export type AlertDialogContentProps = AlertDialogPrimitive.Popup.Props & {
	/** `default` is as wide as a dialog (up to 560px), `sm` is up to 400px. */
	size?: AlertDialogSize;
};
export type AlertDialogHeaderProps = ComponentProps<"div">;
export type AlertDialogFooterProps = ComponentProps<"div">;
export type AlertDialogMediaProps = ComponentProps<"div">;
export type AlertDialogTitleProps = AlertDialogPrimitive.Title.Props;
export type AlertDialogDescriptionProps = AlertDialogPrimitive.Description.Props;
/** The confirming button: a `Button` that also closes the dialog. */
export type AlertDialogActionProps = AlertDialogPrimitive.Close.Props & Pick<ButtonProps, "variant" | "size">;
/** The dismissing button: an outline `Button` that closes the dialog. */
export type AlertDialogCancelProps = AlertDialogPrimitive.Close.Props & Pick<ButtonProps, "variant" | "size">;

/** Groups the parts of an alert dialog. Renders no element, so it takes no `data-slot`; it keeps Base UI's payload generics. */
const AlertDialog = AlertDialogPrimitive.Root;

function AlertDialogTrigger(props: AlertDialogTriggerProps) {
	return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;
}

/** Renders into the root of the nearest `AtmosphereTheme`, so the dialog sees the theme's `--a00-*` overrides. */
function AlertDialogPortal(props: AlertDialogPortalProps) {
	const container = usePortalContainer();
	return <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" container={container} {...props} />;
}

function AlertDialogOverlay({className, ...props}: AlertDialogOverlayProps) {
	return (
		<AlertDialogPrimitive.Backdrop
			data-slot="alert-dialog-overlay"
			className={mergeClassName(styles.overlay, className)}
			{...props}
		/>
	);
}

/**
 * The window. Unless `initialFocus` is given, the focus goes to `AlertDialogCancel` when the dialog opens: the safe
 * answer comes first even when the description holds a link that would otherwise be the first tabbable element.
 */
function AlertDialogContent({className, size = "default", initialFocus, ref, ...props}: AlertDialogContentProps) {
	const popupRef = useRef<HTMLDivElement | null>(null);
	const setRef = useCallback(
		(node: HTMLDivElement | null) => {
			popupRef.current = node;
			if (typeof ref === "function") ref(node);
			else if (ref) ref.current = node;
		},
		[ref]
	);
	return (
		<AlertDialogPortal>
			<AlertDialogOverlay />
			<AlertDialogPrimitive.Popup
				data-slot="alert-dialog-content"
				data-size={size}
				ref={setRef}
				initialFocus={
					initialFocus ??
					(() => popupRef.current?.querySelector<HTMLElement>("[data-slot='alert-dialog-cancel']") ?? true)
				}
				className={mergeClassName(styles.content, className)}
				{...props}
			/>
		</AlertDialogPortal>
	);
}

function AlertDialogHeader({className, ...props}: AlertDialogHeaderProps) {
	return <div data-slot="alert-dialog-header" className={cn(styles.header, className)} {...props} />;
}

function AlertDialogFooter({className, ...props}: AlertDialogFooterProps) {
	return <div data-slot="alert-dialog-footer" className={cn(styles.footer, className)} {...props} />;
}

/** Icon or image tile before the title. Put a 24px `lucide-react` icon inside. */
function AlertDialogMedia({className, ...props}: AlertDialogMediaProps) {
	return <div data-slot="alert-dialog-media" className={cn(styles.media, className)} {...props} />;
}

function AlertDialogTitle({className, ...props}: AlertDialogTitleProps) {
	return (
		<AlertDialogPrimitive.Title
			data-slot="alert-dialog-title"
			className={mergeClassName(styles.title, className)}
			{...props}
		/>
	);
}

function AlertDialogDescription({className, ...props}: AlertDialogDescriptionProps) {
	return (
		<AlertDialogPrimitive.Description
			data-slot="alert-dialog-description"
			className={mergeClassName(styles.description, className)}
			{...props}
		/>
	);
}

/**
 * Confirms the action and closes the dialog. shadcn's base variant renders a plain `Button` here, which leaves the
 * dialog open; this one closes it like the Radix version did. To keep the dialog open (an async confirmation),
 * call `event.preventBaseUIHandler()` in `onClick` and close it yourself.
 */
function AlertDialogAction({className, variant = "default", size = "default", ...props}: AlertDialogActionProps) {
	return (
		<AlertDialogPrimitive.Close
			data-slot="alert-dialog-action"
			className={className}
			render={<Button variant={variant} size={size} />}
			{...props}
		/>
	);
}

function AlertDialogCancel({className, variant = "outline", size = "default", ...props}: AlertDialogCancelProps) {
	return (
		<AlertDialogPrimitive.Close
			data-slot="alert-dialog-cancel"
			className={className}
			render={<Button variant={variant} size={size} />}
			{...props}
		/>
	);
}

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
};

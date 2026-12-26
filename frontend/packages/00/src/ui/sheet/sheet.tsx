"use client";
import type {ComponentProps} from "react";
import {Dialog as SheetPrimitive} from "@base-ui/react/dialog";
import {XIcon} from "lucide-react";
import {cn} from "../../utils";
import {mergeClassName, usePortalContainer} from "../_internal";
import {Button} from "../button";
import styles from "./sheet.module.css";
import {uiText} from "../../locale";

export type SheetSide = "top" | "right" | "bottom" | "left";

export type SheetProps = SheetPrimitive.Root.Props;
export type SheetTriggerProps = SheetPrimitive.Trigger.Props;
export type SheetCloseProps = SheetPrimitive.Close.Props;
export type SheetContentProps = SheetPrimitive.Popup.Props & {
	/** The edge the sheet slides from. Default `right`. */
	side?: SheetSide;
	/** Draws the close button in the corner. Default `true`. */
	showCloseButton?: boolean;
	/** Accessible name of the corner close button. Default «Закрыть». */
	closeLabel?: string;
};
export type SheetHeaderProps = ComponentProps<"div">;
export type SheetFooterProps = ComponentProps<"div">;
export type SheetTitleProps = SheetPrimitive.Title.Props;
export type SheetDescriptionProps = SheetPrimitive.Description.Props;

/** Groups the parts of a sheet. Renders no element, so it takes no `data-slot`; it keeps Base UI's payload generics. */
const Sheet = SheetPrimitive.Root;

function SheetTrigger(props: SheetTriggerProps) {
	return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose(props: SheetCloseProps) {
	return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

/** Renders into the root of the nearest `AtmosphereTheme`, so the sheet sees the theme's `--a00-*` overrides. */
function SheetPortal(props: SheetPrimitive.Portal.Props) {
	const container = usePortalContainer();
	return <SheetPrimitive.Portal data-slot="sheet-portal" container={container} {...props} />;
}

function SheetOverlay({className, ...props}: SheetPrimitive.Backdrop.Props) {
	return (
		<SheetPrimitive.Backdrop
			data-slot="sheet-overlay"
			className={mergeClassName(styles.overlay, className)}
			{...props}
		/>
	);
}

function SheetContent({
	className,
	children,
	side = "right",
	showCloseButton = true,
	closeLabel = uiText("Закрыть"),
	...props
}: SheetContentProps) {
	return (
		<SheetPortal>
			<SheetOverlay />
			<SheetPrimitive.Popup
				data-slot="sheet-content"
				data-side={side}
				className={mergeClassName(styles.content, className)}
				{...props}
			>
				{children}
				{showCloseButton ? (
					<SheetPrimitive.Close
						data-slot="sheet-close"
						aria-label={closeLabel}
						render={<Button variant="ghost" size="icon-sm" className={styles.close} />}
					>
						<XIcon strokeWidth={1.5} aria-hidden="true" />
					</SheetPrimitive.Close>
				) : null}
			</SheetPrimitive.Popup>
		</SheetPortal>
	);
}

function SheetHeader({className, ...props}: SheetHeaderProps) {
	return <div data-slot="sheet-header" className={cn(styles.header, className)} {...props} />;
}

function SheetFooter({className, ...props}: SheetFooterProps) {
	return <div data-slot="sheet-footer" className={cn(styles.footer, className)} {...props} />;
}

function SheetTitle({className, ...props}: SheetTitleProps) {
	return (
		<SheetPrimitive.Title
			data-slot="sheet-title"
			className={mergeClassName(styles.title, className)}
			{...props}
		/>
	);
}

function SheetDescription({className, ...props}: SheetDescriptionProps) {
	return (
		<SheetPrimitive.Description
			data-slot="sheet-description"
			className={mergeClassName(styles.description, className)}
			{...props}
		/>
	);
}

export {Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger};

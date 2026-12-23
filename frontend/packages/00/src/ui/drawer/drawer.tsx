"use client";
import {createContext, useContext, useMemo, type ComponentProps} from "react";
import {Drawer as DrawerPrimitive} from "@base-ui/react/drawer";
import {cn} from "../../utils";
import {mergeClassName, usePortalContainer} from "../_internal";
import styles from "./drawer.module.css";

export type DrawerProps = DrawerPrimitive.Root.Props & {
	/** Draws a small grip on the edge of the drawer that hints at the swipe. Default `false`. */
	showSwipeHandle?: boolean;
};
export type DrawerTriggerProps = DrawerPrimitive.Trigger.Props;
export type DrawerPortalProps = DrawerPrimitive.Portal.Props;
export type DrawerCloseProps = DrawerPrimitive.Close.Props;
export type DrawerOverlayProps = DrawerPrimitive.Backdrop.Props;
export type DrawerSwipeHandleProps = ComponentProps<"div">;
export type DrawerContentProps = DrawerPrimitive.Popup.Props;
export type DrawerHeaderProps = ComponentProps<"div">;
export type DrawerFooterProps = ComponentProps<"div">;
export type DrawerTitleProps = DrawerPrimitive.Title.Props;
export type DrawerDescriptionProps = DrawerPrimitive.Description.Props;

type DrawerContextProps = {
	hasSnapPoints: boolean;
	modal: DrawerPrimitive.Root.Props["modal"];
	showSwipeHandle: boolean;
	swipeDirection: NonNullable<DrawerPrimitive.Root.Props["swipeDirection"]>;
};

const DrawerContext = createContext<DrawerContextProps | null>(null);

function useDrawer() {
	const context = useContext(DrawerContext);
	if (!context) {
		throw new Error("DrawerContent must be used within a Drawer.");
	}
	return context;
}

function Drawer({
	modal = true,
	showSwipeHandle = false,
	snapPoints,
	swipeDirection = "down",
	...props
}: DrawerProps) {
	const hasSnapPoints = snapPoints != null && snapPoints.length > 0;
	const contextValue = useMemo(
		() => ({hasSnapPoints, modal, showSwipeHandle, swipeDirection}),
		[hasSnapPoints, modal, showSwipeHandle, swipeDirection]
	);
	return (
		<DrawerContext.Provider value={contextValue}>
			<DrawerPrimitive.Root
				modal={modal}
				snapPoints={snapPoints}
				swipeDirection={swipeDirection}
				{...props}
			/>
		</DrawerContext.Provider>
	);
}

function DrawerTrigger(props: DrawerTriggerProps) {
	return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />;
}

/** Renders into the root of the nearest `AtmosphereTheme`, so the drawer sees the theme's `--a00-*` overrides. */
function DrawerPortal(props: DrawerPortalProps) {
	const container = usePortalContainer();
	return <DrawerPrimitive.Portal data-slot="drawer-portal" container={container} {...props} />;
}

function DrawerClose(props: DrawerCloseProps) {
	return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />;
}

function DrawerOverlay({className, ...props}: DrawerOverlayProps) {
	return (
		<DrawerPrimitive.Backdrop
			data-slot="drawer-overlay"
			className={mergeClassName(styles.overlay, className)}
			{...props}
		/>
	);
}

function DrawerSwipeHandle({className, ...props}: DrawerSwipeHandleProps) {
	return <div data-slot="drawer-swipe-handle" aria-hidden="true" className={cn(styles.handle, className)} {...props} />;
}

function DrawerContent({className, children, ...props}: DrawerContentProps) {
	const {hasSnapPoints, modal, showSwipeHandle, swipeDirection} = useDrawer();
	const swipeAxis = swipeDirection === "down" || swipeDirection === "up" ? "y" : "x";
	return (
		<DrawerPortal>
			{modal === true ? <DrawerOverlay data-snap-points={hasSnapPoints ? "" : undefined} /> : null}
			<DrawerPrimitive.Viewport
				data-slot="drawer-viewport"
				data-modal={modal}
				className={styles.viewport}
			>
				<DrawerPrimitive.Popup
					data-slot="drawer-popup"
					data-swipe-axis={swipeAxis}
					data-snap-points={hasSnapPoints ? "" : undefined}
					className={mergeClassName(styles.popup, className)}
					{...props}
				>
					{showSwipeHandle ? <DrawerSwipeHandle /> : null}
					<DrawerPrimitive.Content data-slot="drawer-content" className={styles.content}>
						{children}
					</DrawerPrimitive.Content>
				</DrawerPrimitive.Popup>
			</DrawerPrimitive.Viewport>
		</DrawerPortal>
	);
}

function DrawerHeader({className, ...props}: DrawerHeaderProps) {
	return <div data-slot="drawer-header" className={cn(styles.header, className)} {...props} />;
}

function DrawerFooter({className, ...props}: DrawerFooterProps) {
	return <div data-slot="drawer-footer" className={cn(styles.footer, className)} {...props} />;
}

function DrawerTitle({className, ...props}: DrawerTitleProps) {
	return (
		<DrawerPrimitive.Title
			data-slot="drawer-title"
			className={mergeClassName(styles.title, className)}
			{...props}
		/>
	);
}

function DrawerDescription({className, ...props}: DrawerDescriptionProps) {
	return (
		<DrawerPrimitive.Description
			data-slot="drawer-description"
			className={mergeClassName(styles.description, className)}
			{...props}
		/>
	);
}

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
};

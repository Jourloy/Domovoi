import {createElement, type HTMLAttributes, type ReactNode} from "react";
import {atmosphereInkSurfaceProps} from "../../ink-scope";
import {cn} from "../../utils";
import styles from "./frame.module.css";

export type AtmosphereFrameProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** The side column: an `AtmosphereFrameSide`. Without it the frame has one column of panels. */
	side?: ReactNode;
	/** The panels of the page. */
	children?: ReactNode;
	/**
	 * The element of the column of panels: `div` by default, `main` when the panels are the main content of the page
	 * (then a footer panel should stay outside the frame or be a plain `div`).
	 */
	contentAs?: "div" | "main";
	/** Attributes of the column of panels, for example `{id: "main"}` for a skip link. */
	contentProps?: Omit<HTMLAttributes<HTMLElement>, "children">;
};

/**
 * The page as a device (00.md section 20): a graphite bezel (`--a00-frame-bezel`) with a frame gap of
 * 10 / 8 / 6 px, on it a column of `AtmospherePanel`s separated by seams of the bezel and, with `side`, a sticky
 * side panel of 248 px. While a frame is on the page it also paints `html` and `body` in the bezel colour (a pure `html:has(...)`
 * rule of its own stylesheet), so there is no light strip when the page is scrolled past its edge or is shorter than the window.
 */
export function AtmosphereFrame({
	side,
	children,
	contentAs = "div",
	contentProps,
	className,
	...props
}: AtmosphereFrameProps) {
	const {className: contentClassName, ...restContentProps} = contentProps ?? {};
	return (
		<div
			{...props}
			data-slot="frame"
			data-has-side={side ? "" : undefined}
			className={cn(styles.root, className)}
		>
			{side}
			{createElement(contentAs, {
				...restContentProps,
				"data-slot": "frame-content",
				className: cn(styles.content, contentClassName),
				children,
			})}
		</div>
	);
}

export type AtmosphereFrameSideProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {
	/** The element: `div` by default (the navigation inside carries the landmark). */
	as?: "div" | "aside" | "header";
	/** `paper`: the page ground. `ink`: a dark panel that re-themes everything inside. */
	tone?: "paper" | "ink";
	/** The top slot: the brand, an avatar, a short description. */
	top?: ReactNode;
	/** The bottom slot, pinned to the bottom edge: actions and contacts. */
	bottom?: ReactNode;
	/** The middle: usually an `AtmosphereFrameNav`. It scrolls when it is long. */
	children?: ReactNode;
};

/**
 * The side panel of `AtmosphereFrame`: a top slot, a scrolling middle and a pinned bottom slot. Below 960 px it turns into a
 * normal top panel (not sticky): the brand and the bottom actions in a row, the navigation as a horizontal row.
 */
export function AtmosphereFrameSide({
	as = "div",
	tone = "paper",
	top,
	bottom,
	children,
	className,
	...props
}: AtmosphereFrameSideProps) {
	const classes = cn(styles.side, className);
	return createElement(
		as,
		{
			...props,
			...(tone === "ink" ? atmosphereInkSurfaceProps(classes) : {className: classes}),
			"data-slot": "frame-side",
			"data-tone": tone,
		},
		<>
			{top != null ? <div className={styles.top}>{top}</div> : null}
			{children != null ? <div className={styles.middle}>{children}</div> : null}
			{bottom != null ? <div className={styles.bottom}>{bottom}</div> : null}
		</>
	);
}

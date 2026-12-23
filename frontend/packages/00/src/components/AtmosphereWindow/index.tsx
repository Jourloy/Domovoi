import {createElement, type HTMLAttributes, type ReactNode} from "react";
import {atmosphereInkSurfaceProps} from "../../ink-scope";
import {cn} from "../../utils";
import {AtmosphereMarks} from "../AtmosphereMarks";
import styles from "./window.module.css";

export {AtmosphereLiveStatus, type AtmosphereLiveStatusProps} from "./live-status";

export type AtmosphereWindowClassNames = Partial<
	Record<"bar" | "path" | "aside" | "actions" | "body" | "footer", string> & {
		/** @deprecated The window has no dots since the "Окна" edition; the key is accepted and ignored. */
		dots: string;
	}
>;

/**
 * The name of the window: a `path` (the way from the product to the screen, `["ritm", "заказы"]`), a `title` (one string), or both. When both
 * are given the `title` is what is shown and what names the region.
 */
type AtmosphereWindowNaming =
	| {
			/** Where the scene lives, from the product to the screen. Also the name of the region (segments joined by " / "). */
			path: readonly string[];
			/** The name of the window as one string; it wins over the `path` when both are given. */
			title?: string;
	  }
	| {
			path?: readonly string[];
			title: string;
	  };

export type AtmosphereWindowProps = Omit<HTMLAttributes<HTMLElement>, "children" | "title"> &
	AtmosphereWindowNaming & {
		/** The right end of the bar: a switch, a pair of buttons, a status. They sit in a tab of the face colour, so they read like controls anywhere else. */
		actions?: ReactNode;
		/** Something small in the bar, in the colours of the bar, before the actions: a counter, a time. */
		titleAside?: ReactNode;
		/** The bottom bar: a caption, a hint, a status (`AtmosphereLiveStatus`). */
		footer?: ReactNode;
		/** Crop marks on the corners of the scene, under the bar and above the footer. */
		marks?: "corners" | "cross";
		/**
		 * `paper` (default) reads the tokens of the surface the window stands on: a light window on a paper panel, a dark one on an ink panel.
		 * `ink` is dark on any surface (the window re-themes its own subtree like an ink panel, 00.md 20.4).
		 */
		tone?: "paper" | "ink";
		/** The hard offset shadow (no blur). Default on. */
		shadow?: boolean;
		/**
		 * The inner padding of the scene. Default off: a scene of a product (a feed, a table) pads its own content. A window that holds text turns
		 * it on.
		 */
		padded?: boolean;
		/** The element: `section` (a named region) by default; `figure` (named too) for an illustration; `div` when no landmark is wanted. */
		as?: "section" | "div" | "figure";
		/** The scene: a real product interface or a real result. */
		children?: ReactNode;
		classNames?: AtmosphereWindowClassNames;
		/** The class of the scene, for a window that scrolls inside or needs a layout of its own. */
		bodyClassName?: string;
	};

/**
 * The window of a product scene (00.md section 20.6, "Окна" edition): a square rectangle with a one-pixel ink line, a hard offset shadow and a
 * title bar, a strip of pixel stripes with the name of the window in a solid monospace tab. The name is a `path` or a `title`; the region
 * is named by it. An optional footer bar closes the window. Only for a real interface or result, never for marketing text.
 */
export function AtmosphereWindow({
	path,
	title,
	actions,
	titleAside,
	footer,
	marks,
	tone = "paper",
	shadow = true,
	padded = false,
	as = "section",
	children,
	classNames = {},
	bodyClassName,
	className,
	...props
}: AtmosphereWindowProps) {
	const segments = title != null ? [title] : (path ?? []);
	const name = segments.join(" / ");
	const base = cn(styles.root, className);
	const surface = tone === "ink" ? atmosphereInkSurfaceProps(base) : {className: base};
	return createElement(
		as,
		{
			"aria-label": as !== "div" && name ? name : undefined,
			...props,
			...surface,
			"data-slot": "window",
			"data-tone": tone,
			"data-shadow": shadow ? "true" : "false",
			"data-padded": padded ? "true" : "false",
		},
		<>
			<div className={cn(styles.bar, classNames.bar)} data-slot="window-bar">
				<p className={cn(styles.path, classNames.path)} data-slot="window-title">
					{segments.map((segment, index) => (
						<span key={`${index}-${segment}`} className={styles.segment}>
							{segment}
						</span>
					))}
				</p>
				{titleAside != null ? (
					<span className={cn(styles.aside, classNames.aside)} data-slot="window-aside">
						{titleAside}
					</span>
				) : null}
				{actions != null ? (
					<div className={cn(styles.actions, classNames.actions)} data-slot="window-actions">
						{actions}
					</div>
				) : null}
			</div>
			<div className={cn(styles.body, classNames.body, bodyClassName)} data-slot="window-body">
				{children}
				{marks ? <AtmosphereMarks variant={marks} /> : null}
			</div>
			{footer != null ? (
				<div className={cn(styles.footer, classNames.footer)} data-slot="window-footer">
					{footer}
				</div>
			) : null}
		</>
	);
}

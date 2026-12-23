import {createElement, type HTMLAttributes} from "react";
import {atmosphereInkSurfaceProps} from "../../ink-scope";
import {cn} from "../../utils";
import {AtmosphereMarks} from "../AtmosphereMarks";
import styles from "./panel.module.css";

export type AtmospherePanelProps = HTMLAttributes<HTMLElement> & {
	/** The element: `section` by default. Use `header`, `footer` or `main` when the panel is that landmark. */
	as?: "section" | "div" | "header" | "footer" | "main" | "article" | "aside";
	/** `paper`: the page ground. `ink`: the dark panel that re-themes everything inside. */
	tone?: "paper" | "ink";
	/**
	 * Colour band (00.md section 3.1): the panel is painted `pink`, `green` or `lilac` instead of the
	 * page ground, and inside it the muted text is the darker `--a00-band-muted`. A paper panel only: `tone="ink"` ignores it.
	 */
	band?: "pink" | "green" | "lilac";
	/** Crop marks on the edges of the panel. */
	marks?: "corners" | "cross";
	/** Inner padding: `md` is `clamp(24px, 4vw, 64px)` (default), `lg` is `clamp(32px, 6vw, 96px)`. */
	padding?: "md" | "lg" | "none";
};

/**
 * A panel of the framed page (00.md section 20): a square block that sits on the graphite bezel of `AtmosphereFrame`; with
 * `tone="ink"` a dark one that re-themes everything inside, with `band` a full-bleed colour band.
 */
export function AtmospherePanel({
	as = "section",
	tone = "paper",
	band,
	marks,
	padding = "md",
	className,
	children,
	...props
}: AtmospherePanelProps) {
	const ink = tone === "ink";
	return createElement(
		as,
		{
			...props,
			...(ink ? atmosphereInkSurfaceProps(cn(styles.root, className)) : {className: cn(styles.root, className)}),
			"data-slot": "panel",
			"data-tone": tone,
			"data-band": ink ? undefined : band,
			"data-padding": padding,
		},
		<>
			{marks ? <AtmosphereMarks variant={marks} /> : null}
			{children}
		</>
	);
}

import {createElement, type CSSProperties, type ElementType, type HTMLAttributes, type ReactNode, type SVGProps} from "react";
import {cn} from "../../utils";
import styles from "./scene.module.css";

/**
 * What a beat does while its range of the scroll goes by (00.md section 20.13):
 *
 * - `rise`: comes up from `distance` px below (default 28) while it fades in;
 * - `slide`: comes in from a `side` (`start`, `end`, `top`, `bottom`; default `start`) by `distance` px (default 72), fading in, and
 *   settles into its `tilt` (it arrives turned three times as far as it rests);
 * - `pop`: grows from 86% with a small overshoot while it fades in;
 * - `fade`: opacity only;
 * - `fill`: a bar that grows along its axis to `--bar-value` (see `AtmosphereSceneBar`);
 * - `draw`: an SVG line that draws itself, start to end (use `AtmosphereSceneStroke`, which is the beat for an SVG shape);
 * - `none`: no effect; the element is only placed on the canvas (a heading, a label).
 */
export type AtmosphereSceneEffect = "rise" | "slide" | "pop" | "fade" | "fill" | "draw" | "none";

export type AtmosphereSceneSide = "start" | "end" | "top" | "bottom";

type SceneStyle = CSSProperties & Record<`--${string}`, string | number | undefined>;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** A share of the scroll, as a CSS number (4 decimals are a pixel on a 10 000 px scroll). */
const share = (value: number) => String(Math.round(clamp01(value) * 10000) / 10000);

/** The default length of a beat in shares of the scene: a pop or a rise is short, a draw or a fill takes longer. */
const DEFAULT_LENGTH: Record<AtmosphereSceneEffect, number> = {
	rise: 0.12,
	slide: 0.14,
	pop: 0.1,
	fade: 0.1,
	fill: 0.25,
	draw: 0.2,
	none: 0.1,
};

export type AtmosphereSceneBeatProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {
	/** The element: `div` by default; `li` in a list, `h2` for a heading that is placed and not animated. */
	as?: ElementType;
	children?: ReactNode;
	/** What the beat does (see `AtmosphereSceneEffect`). Default `rise`. */
	effect?: AtmosphereSceneEffect;
	/** The share of the pinned scroll (0 to 1) where the effect starts. Default 0. */
	from?: number;
	/** The share where it ends; the beat is in its final state from here on. Default: `from` plus the usual length of the effect. */
	to?: number;
	/**
	 * Turns the beat round: it starts in its final look and leaves during the range (a message that gives way, a stage that is
	 * replaced). The same effect, played backwards.
	 */
	leave?: boolean;
	/** For `slide`: the side the beat comes from. Default `start` (the inline-start edge: left in a left-to-right page). */
	side?: AtmosphereSceneSide;
	/** How far it travels, in px. Default 28 for `rise`, 72 for `slide`. */
	distance?: number;
	/** The pose it rests in, in degrees (a message put down at an angle). Static layouts (no pin) do not turn. Default 0. */
	tilt?: number;
	/** First column of the grid of the canvas it occupies (1-based), with `columns` of `AtmosphereScrollScene`. Pinned scene only. */
	col?: number;
	/** How many columns it spans. Default 1. */
	colSpan?: number;
	/** First row of the grid of the canvas (1-based; the canvas has `rows` rows). Pinned scene only. */
	row?: number;
	/** How many rows it spans. Default 1. */
	rowSpan?: number;
	/** The place inside its cells: vertical `align` (default `start`) and horizontal `justify` (default `stretch`). */
	align?: "start" | "center" | "end" | "stretch";
	justify?: "start" | "center" | "end" | "stretch";
	/** The beat is decoration of the pinned stage (a connector between objects, a guide) and is not shown in a static scene. */
	pinnedOnly?: boolean;
};

/**
 * One thing on the stage of an `AtmosphereScrollScene` that happens during a range of the scroll (00.md section 20.13): a message that
 * comes in, a pill that pops up, a line that is drawn. `from` and `to` are shares of the pinned scroll, `col`, `row` and their spans
 * put the beat on the grid of the canvas. In a static scene (no pin: reduced motion, no script, a narrow or short screen)
 * the beat is a normal block in its final state, one under another in the order of the DOM, so the DOM order is the reading order.
 * Keep controls out of a beat: before its range it is transparent and a control that cannot be seen should not take the focus.
 */
export function AtmosphereSceneBeat({
	as = "div",
	effect = "rise",
	from = 0,
	to,
	leave = false,
	side = "start",
	distance,
	tilt = 0,
	col,
	colSpan,
	row,
	rowSpan,
	align,
	justify,
	pinnedOnly = false,
	className,
	style,
	children,
	...props
}: AtmosphereSceneBeatProps) {
	const start = clamp01(from);
	const end = Math.max(start + 0.001, clamp01(to ?? start + DEFAULT_LENGTH[effect]));
	const inline: SceneStyle = {...style};
	inline["--beat-from"] = share(start);
	inline["--beat-to"] = share(Math.min(1, end));
	if (effect === "rise" || effect === "slide") {
		const travel = Math.max(0, distance ?? (effect === "rise" ? 28 : 72));
		const direction = effect === "rise" ? "bottom" : side;
		inline["--beat-dx"] = direction === "start" ? `${-travel}px` : direction === "end" ? `${travel}px` : "0px";
		inline["--beat-dy"] = direction === "top" ? `${-travel}px` : direction === "bottom" ? `${travel}px` : "0px";
	}
	if (tilt) inline["--beat-tilt"] = `${tilt}deg`;
	if (col !== undefined) inline["--beat-col"] = Math.max(1, Math.round(col));
	if (colSpan !== undefined) inline["--beat-col-span"] = Math.max(1, Math.round(colSpan));
	if (row !== undefined) inline["--beat-row"] = Math.max(1, Math.round(row));
	if (rowSpan !== undefined) inline["--beat-row-span"] = Math.max(1, Math.round(rowSpan));
	return createElement(
		as,
		{
			...props,
			"data-slot": "scene-beat",
			"data-effect": effect,
			"data-leave": leave ? "" : undefined,
			"data-side": effect === "slide" ? side : undefined,
			"data-align": align,
			"data-justify": justify,
			"data-pinned-only": pinnedOnly ? "" : undefined,
			className: cn(styles.beat, className),
			style: inline,
		},
		children
	);
}

export type AtmosphereSceneStrokeProps = Omit<SVGProps<SVGElement>, "ref" | "from" | "to"> & {
	/** The shape: `path` (default), `line`, `polyline`, `polygon`, `circle`, `rect` or `ellipse`. */
	as?: "path" | "line" | "polyline" | "polygon" | "circle" | "rect" | "ellipse";
	/** The share of the pinned scroll where the drawing starts. Default 0. */
	from?: number;
	/** The share where the line is whole. Default: `from` plus 0.2. */
	to?: number;
	/** Undraws the line during the range instead of drawing it. */
	leave?: boolean;
};

/**
 * An SVG line that draws itself during its range of the scroll, from its start to its end (00.md section 20.13): a connector between
 * two objects, the line of a chart. It is an SVG shape of its own: put it in an `<svg>` that is placed on the canvas (a beat with
 * `effect="none"`). A shape is drawn by the length of its outline, which a stylesheet cannot know, so the component gives it
 * `pathLength="1"`; set `fill="none"` and a `stroke` (and `vectorEffect="non-scaling-stroke"` when the `<svg>` is stretched). The stroke is
 * whole in a static scene.
 */
export function AtmosphereSceneStroke({as = "path", from = 0, to, leave = false, style, ...props}: AtmosphereSceneStrokeProps) {
	const start = clamp01(from);
	const end = Math.max(start + 0.001, clamp01(to ?? start + DEFAULT_LENGTH.draw));
	const inline: SceneStyle = {...style};
	inline["--beat-from"] = share(start);
	inline["--beat-to"] = share(Math.min(1, end));
	return createElement(as, {
		...props,
		pathLength: 1,
		"data-slot": "scene-beat",
		"data-effect": "draw",
		"data-leave": leave ? "" : undefined,
		style: inline,
	});
}

export type AtmosphereSceneLabel = string | {text: string; column?: number; at?: number};

export type AtmosphereSceneColumnsProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/**
	 * The numbers printed at the top of the columns: `"01"` or `{text, column, at}`. A string goes to the column of its position;
	 * `column` (1-based) puts it in another one; `at` (a share of the scroll) makes the number turn from muted to ink when the scroll
	 * gets there. Plain small figures, `aria-hidden`: the numbering of the steps is in the content.
	 */
	labels?: readonly AtmosphereSceneLabel[];
};

/**
 * The guides of the stage (00.md section 20.13): `columns` equal columns divided by hairlines from edge to edge, with numbers at
 * the top, as in a layout. Decoration only, `aria-hidden`, hidden in a static scene. Put it first in the scene, before the beats.
 */
export function AtmosphereSceneColumns({labels = [], className, ...props}: AtmosphereSceneColumnsProps) {
	return (
		<div {...props} aria-hidden="true" data-slot="scene-columns" className={cn(styles.columns, className)}>
			{labels.map((label, position) => {
				const item = typeof label === "string" ? {text: label} : label;
				const column = Math.max(1, Math.round(item.column ?? position + 1));
				const at = item.at;
				const inline: SceneStyle = {"--label-col": column};
				if (at !== undefined) {
					inline["--beat-from"] = share(at - 0.04);
					inline["--beat-to"] = share(at);
				}
				return (
					<span
						key={`${column}-${item.text}`}
						data-slot={at !== undefined ? "scene-beat" : "scene-label"}
						data-effect={at !== undefined ? "label" : undefined}
						className={styles.label}
						style={inline}
					>
						{item.text}
					</span>
				);
			})}
		</div>
	);
}

export type AtmosphereSceneRailProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** The share of the scroll where the fill starts. Default 0. */
	from?: number;
	/** The share where it is full. Default 1. */
	to?: number;
	/** The edge of the stage it stands on: `start` (default) or `end`. */
	placement?: "start" | "end";
};

/**
 * The progress rail (00.md section 20.13): a thin vertical bar along an edge of the stage that fills, in the signature colour, from
 * the first share of the scroll to the last. It tells how much of the scene is left. Decoration, `aria-hidden`, hidden in a static scene.
 */
export function AtmosphereSceneRail({from = 0, to = 1, placement = "start", className, style, ...props}: AtmosphereSceneRailProps) {
	const start = clamp01(from);
	const end = Math.max(start + 0.001, clamp01(to));
	const inline: SceneStyle = {...style, "--beat-from": share(start), "--beat-to": share(Math.min(1, end))};
	return (
		<div {...props} aria-hidden="true" data-slot="scene-rail" data-placement={placement} className={cn(styles.rail, className)} style={inline}>
			<span className={styles.railFill} data-slot="scene-beat" data-effect="fill" data-orientation="vertical" />
		</div>
	);
}

export type AtmosphereSceneBarProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** How full the bar ends up, 0 to 1. Default 1. */
	value?: number;
	/** The share of the scroll where it starts to fill. Default 0. */
	from?: number;
	/** The share where it reaches `value`. Default: `from` plus 0.25. */
	to?: number;
	/** The name of the quantity (for a screen reader: `role="progressbar"`, `aria-valuenow` is the final value in per cent). */
	label?: string;
};

/**
 * A horizontal bar that fills during its range (00.md section 20.13): a track and a fill, in the signature colour. It stands for a
 * real quantity (the share of an order that is packed), so `value` is the final fill and the bar has the role of a progress bar
 * with that value, whatever the scroll has reached. In a static scene it is already full to `value`.
 */
export function AtmosphereSceneBar({value = 1, from = 0, to, label, className, style, ...props}: AtmosphereSceneBarProps) {
	const final = clamp01(value);
	const start = clamp01(from);
	const end = Math.max(start + 0.001, clamp01(to ?? start + DEFAULT_LENGTH.fill));
	const inline: SceneStyle = {...style, "--beat-from": share(start), "--beat-to": share(Math.min(1, end)), "--bar-value": share(final)};
	return (
		<div
			{...props}
			role="progressbar"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(final * 100)}
			data-slot="scene-bar"
			className={cn(styles.bar, className)}
			style={inline}
		>
			<span className={styles.barFill} data-slot="scene-beat" data-effect="fill" data-orientation="horizontal" />
		</div>
	);
}

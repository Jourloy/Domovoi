/*
 * No "use client": every part is plain markup. `useRender` only runs hooks in the browser (it checks `document`), so a Server
 * Component renders the whole grid, `render={<Link />}` on a cell included. The layout lives in CSS (container queries), not in JS.
 */
import type {ComponentProps, CSSProperties, ReactNode} from "react";
import {useRender} from "@base-ui/react/use-render";
import {ArrowRight, ArrowUpRight} from "lucide-react";
import {holoFoilClass} from "../../holo-foil";
import {cn} from "../../utils";
import {bentoRecipes, bentoSizes, type BentoColumns, type BentoRecipe, type BentoSize} from "./recipes";
import styles from "./bento-grid.module.css";

/** Space between cells in px, a step of the spacing scale of 00.md section 6. */
export type BentoGap = 8 | 12 | 16 | 24 | 32;
/** Least height of one row: `sm` 136 px, `md` 176 px, `lg` 232 px. A cell that is `n` rows tall is `n` rows plus the gaps between them. */
export type BentoRowHeight = "sm" | "md" | "lg";
/**
 * Columns or rows a cell takes. A number holds at every width the grid has more than one column; an object sets it per width of the
 * container: `lg` from 960 px up (the configured number of columns), `md` from 600 to 959 px (two columns, three for six columns).
 */
export type BentoSpan = number | {md?: number; lg?: number};
/**
 * `outlined` (default; paper when the product chose it), `paper`, `soft`, `accent`, `open`, `holo` (the holographic foil of
 * 00.md 20.10: one main cell per screen, a light iridescent cell).
 */
export type BentoTone = "outlined" | "paper" | "soft" | "accent" | "open" | "holo";
export type BentoTitleSize = "default" | "feature";
/**
 * A soft colour in one corner of a cell (00.md 20.12): the foil palette of 9.2 at low strength (lilac, mint, blue, pink, peach, yellow).
 * Quiet by design: at most 38 % at the very corner, away from the title, so the text keeps 4.5:1.
 */
export type BentoTint = "lilac" | "mint" | "blue" | "pink" | "peach" | "yellow";
/** The corner the tint comes from: `tl`, `tr` (default), `bl`, `br`. */
export type BentoTintAt = "tl" | "tr" | "bl" | "br";
/** `stack` (default): header, then visual. `schematic`: index and icon on top, the schematic in the middle, title and description at the bottom. */
export type BentoLayout = "stack" | "schematic";
export type BentoMediaAlign = "start" | "center" | "end";

export type {BentoColumns, BentoRecipe, BentoSize};
export {bentoRecipes, bentoSizes};

const MAX_COL_SPAN = 6;
const MAX_ROW_SPAN = 4;

function clampSpan(value: number, max: number): number | undefined {
	if (!Number.isFinite(value)) return undefined;
	return Math.min(Math.max(Math.round(value), 1), max);
}

/** The custom properties of a cell. Inline, so an explicit span beats the CSS of a recipe and the class of the consumer. */
function spanStyle(size?: BentoSize, colSpan?: BentoSpan, rowSpan?: BentoSpan): CSSProperties {
	const style: Record<string, number> = {};
	if (size) {
		const [columns, rows] = bentoSizes[size];
		style["--bento-col"] = columns;
		style["--bento-row"] = rows;
	}
	const apply = (axis: "col" | "row", span: BentoSpan | undefined, max: number) => {
		if (span === undefined) return;
		const wide = typeof span === "number" ? span : span.lg;
		const medium = typeof span === "number" ? undefined : span.md;
		const wideValue = wide === undefined ? undefined : clampSpan(wide, max);
		const mediumValue = medium === undefined ? undefined : clampSpan(medium, max);
		if (wideValue !== undefined) style[`--bento-${axis}`] = wideValue;
		if (mediumValue !== undefined) style[`--bento-md-${axis}`] = mediumValue;
	};
	apply("col", colSpan, MAX_COL_SPAN);
	apply("row", rowSpan, MAX_ROW_SPAN);
	return style as CSSProperties;
}

export type BentoGridProps = useRender.ComponentProps<"div"> & {
	/** Columns at the widest container (960 px and more): 2, 3, 4 or 6. Default 4. Narrower, the grid has 2 columns (3 for six) and then one. */
	columns?: BentoColumns;
	/** Space between cells: 8, 12, 16, 24 or 32 px. Default 16. */
	gap?: BentoGap;
	/** Least height of a row: `sm`, `md` or `lg`. Default `md`. */
	rowHeight?: BentoRowHeight;
	/** Packs a later cell into an earlier hole: no holes, but the cells leave the reading order. Off by default. */
	dense?: boolean;
	/** A ready composition for an exact number of cells (`bentoRecipes`). It sets the cell spans by position and the number of columns. */
	recipe?: BentoRecipe;
};
export type BentoItemProps = useRender.ComponentProps<"div"> & {
	/** Footprint at the widest container: `1x1`, `2x1`, `1x2`, `2x2`, `3x1`, `3x2` or `full` (the whole row). */
	size?: BentoSize;
	/** Columns the cell takes, 1 to 6; clamped to the columns the container has. Beats `size`. */
	colSpan?: BentoSpan;
	/** Rows the cell takes, 1 to 4; one row in a one-column grid. Beats `size`. */
	rowSpan?: BentoSpan;
};
export type BentoCardProps = useRender.ComponentProps<"div"> & {
	tone?: BentoTone;
	/**
	 * `schematic`: the anatomy of a feature cell (00.md 20.12): `BentoCardTop` first, the middle given to `BentoCardArt`, the header at
	 * the bottom. The DOM order stays the reading order (top, header, art); the layout only moves it. Default `stack`.
	 */
	layout?: BentoLayout;
	/** A faint grid of dots in the background of the cell. Not on `holo` and `accent`, which have a coat of their own. Default false. */
	grid?: boolean;
	/** A soft colour in one corner (`BentoTint`). Not on `holo` and `accent`. Default none. */
	tint?: BentoTint;
	/** The corner of the tint. Default `tr`. */
	tintAt?: BentoTintAt;
	/** A small corner tick at the bottom-right of the cell. Default false. */
	corner?: boolean;
	/**
	 * The light under the cursor (a fine pointer): a soft glow that follows the cursor inside the cell and a lit edge.
	 * Default true; `false` keeps one cell still. A keyboard focus inside the cell shows the same glow, static.
	 */
	glow?: boolean;
};
export type BentoCardHeaderProps = ComponentProps<"div">;
export type BentoCardIconProps = ComponentProps<"div">;
export type BentoCardTitleProps = useRender.ComponentProps<"h3"> & {
	/**
	 * @deprecated The size of a title follows its level (00.md 5.3), not the weight of the cell: `feature` marks the dominant cell
	 * (`data-size`) and changes nothing in the title. Tell the cell apart by its area, content and icon.
	 */
	size?: BentoTitleSize;
};
export type BentoCardDescriptionProps = ComponentProps<"p">;
export type BentoCardMediaProps = ComponentProps<"div"> & {
	/** Reaches the edges of the cell (and takes its corners at the first and last place) instead of keeping the inset. */
	bleed?: boolean;
	/** Where the content sits in the area: `start` (default), `center` or `end`. */
	align?: BentoMediaAlign;
	/** Fixed proportion (`"16 / 9"` or `1.5`) instead of filling the free height of the cell. */
	ratio?: string | number;
	/** Least height of the area in px: what an image or a chart gets when the cell is one column wide and as tall as its content. */
	minHeight?: number;
};
export type BentoCardFooterProps = ComponentProps<"div">;
export type BentoCardTopProps = Omit<ComponentProps<"div">, "children"> & {
	/** A small line icon (16 px, `strokeWidth` 1.5), decorative. A UI icon of 9.3, not a holographic one. */
	icon?: ReactNode;
	/** The number of the cell (`"01"`), decorative: Geist, muted, tabular. Not a heading and not read aloud. */
	index?: ReactNode;
	/** The arrow ↗ at the top-right that appears on hover and focus. Set it when the cell is a link. Default false. */
	arrow?: boolean;
};
export type BentoCardArtProps = ComponentProps<"div"> & {
	/** Least height of the area in px. Default 112. */
	minHeight?: number;
};
export type BentoCardActionProps = useRender.ComponentProps<"span"> & {
	/** The arrow after the label. Default true. */
	arrow?: boolean;
};

/**
 * A grid of cells of different weight that adapts to its own width (container queries), not to the window. Twelve fine
 * columns carry the cells; the cells take whole steps of the configured columns. From 960 px of container width the grid has
 * `columns` columns (4 by default), from 600 px two (three when `columns={6}`), below that one. DOM order is the visual order
 * unless `dense` is set. The grid needs a parent with a width of its own (not `inline-block`, not `width: max-content`).
 */
function BentoGrid({columns = 4, gap = 16, rowHeight = "md", dense = false, recipe, className, render, ...props}: BentoGridProps) {
	const resolved = recipe ? bentoRecipes[recipe].columns : columns;
	return useRender({
		defaultTagName: "div",
		props: {...props, className: cn(styles.root, className)},
		render,
		state: {slot: "bento-grid", columns: resolved, gap, "row-height": rowHeight, dense, recipe},
	});
}

/**
 * A cell of the grid: its footprint and nothing else. A `<div>`; `render={<Link href="…" />}` makes the whole cell one link (a
 * stationary hit area with the focus ring, the card inside it lifts, 00.md section 10.2). Put a `BentoCard` (or any block) inside.
 */
function BentoItem({size, colSpan, rowSpan, className, style, render, ...props}: BentoItemProps) {
	return useRender({
		defaultTagName: "div",
		props: {...props, className: cn(styles.item, className), style: {...spanStyle(size, colSpan, rowSpan), ...style}},
		render,
		state: {slot: "bento-item", size},
	});
}

/**
 * The surface of a cell: outlined like `Card` and `AtmosphereCard` (paper when the product chose paper), the radius
 * `--a00-radius-card`. The inset is 24 px (20 px in a container narrower than 440 px). It fills the height of its cell.
 */
function BentoCard({
	tone = "outlined",
	layout = "stack",
	grid = false,
	tint,
	tintAt = "tr",
	corner = false,
	glow = true,
	className,
	render,
	...props
}: BentoCardProps) {
	return useRender({
		defaultTagName: "div",
		props: {...props, className: cn(styles.card, tone === "holo" && holoFoilClass, className)},
		render,
		state: {
			slot: "bento-card",
			tone,
			layout: layout === "schematic" ? layout : undefined,
			grid,
			tint,
			"tint-at": tint ? tintAt : undefined,
			corner,
			glow: glow ? undefined : "off",
		},
	});
}

/**
 * The top row of a feature cell (00.md 20.12): a small line icon and the number of the cell on the left, the arrow ↗ on the right
 * (it shows on hover and focus when `arrow` is set). Everything in it is decoration: it is `aria-hidden`, the title says what the cell is.
 */
function BentoCardTop({icon, index, arrow = false, className, ...props}: BentoCardTopProps) {
	return (
		<div data-slot="bento-card-top" aria-hidden="true" className={cn(styles.top, className)} {...props}>
			{icon ? <span className={styles.topIcon}>{icon}</span> : null}
			{index != null ? <span className={styles.topIndex}>{index}</span> : null}
			{arrow ? <ArrowUpRight className={styles.topArrow} size={16} strokeWidth={1.5} /> : null}
		</div>
	);
}

/**
 * The middle of a feature cell: a schematic illustration of what the feature does (`AtmosphereSchematic`, the kit of
 * `@jourloy/00/components`, or any SVG). Decorative by default (`aria-hidden`): the title and description carry the meaning; pass
 * `aria-hidden={false}` with `role="img"` and a label when the picture itself says something. Takes the free height of the cell.
 */
function BentoCardArt({minHeight, className, style, ...props}: BentoCardArtProps) {
	const vars: Record<string, string> = {};
	if (minHeight !== undefined) vars["--bento-art-min"] = `${minHeight}px`;
	return (
		<div
			aria-hidden="true"
			data-slot="bento-card-art"
			className={cn(styles.art, className)}
			style={{...(vars as CSSProperties), ...style}}
			{...props}
		/>
	);
}

/** The icon and the text of the cell, stacked. Optional: the parts also work straight in the card. */
function BentoCardHeader({className, ...props}: BentoCardHeaderProps) {
	return <div data-slot="bento-card-header" className={cn(styles.header, className)} {...props} />;
}

/** The slot for one pixel icon (`AtmosphereIcon`) of the cell: it keeps its size and does not shrink. */
function BentoCardIcon({className, ...props}: BentoCardIconProps) {
	return <div data-slot="bento-card-icon" className={cn(styles.icon, className)} {...props} />;
}

/**
 * The heading of the cell. Its level decides the look (00.md 5.3): an `h3` by default (Lora 24 / 500), `render={<h2 />}` makes it
 * H2 (Lora 28 to 32 / 600), the same as any other H2 of the page. `size="feature"` marks the dominant cell and does not
 * change the title.
 */
function BentoCardTitle({size = "default", className, render, ...props}: BentoCardTitleProps) {
	return useRender({
		defaultTagName: "h3",
		props: {...props, className: cn(styles.title, className)},
		render,
		state: {slot: "bento-card-title", size},
	});
}

function BentoCardDescription({className, ...props}: BentoCardDescriptionProps) {
	return <p data-slot="bento-card-description" className={cn(styles.description, className)} {...props} />;
}

/**
 * The visual of the cell: a fragment of the real interface, a chart, a figure, an image. It takes the free height of the cell
 * (and `minHeight` when the cell is as tall as its content). `bleed` takes it to the edges of the cell.
 */
function BentoCardMedia({bleed = false, align = "start", ratio, minHeight, className, style, ...props}: BentoCardMediaProps) {
	const vars: Record<string, string | number> = {};
	if (ratio !== undefined) vars["--bento-media-ratio"] = ratio;
	if (minHeight !== undefined) vars["--bento-media-min"] = `${minHeight}px`;
	return (
		<div
			data-slot="bento-card-media"
			data-bleed={bleed ? "" : undefined}
			data-align={align}
			data-ratio={ratio !== undefined ? "" : undefined}
			className={cn(styles.media, className)}
			style={{...(vars as CSSProperties), ...style}}
			{...props}
		/>
	);
}

/** The foot of the cell: sits at the bottom, wraps. Holds buttons and links, or one `BentoCardAction`. */
function BentoCardFooter({className, ...props}: BentoCardFooterProps) {
	return <div data-slot="bento-card-footer" className={cn(styles.footer, className)} {...props} />;
}

/**
 * A label with an arrow. A `<span>` and not interactive by default: in a link cell it tells that the cell leads somewhere (no link
 * inside a link). `render={<Link href="…" />}` makes it a real link in a cell that is not a link itself (44 px tall).
 */
function BentoCardAction({arrow = true, className, children, render, ...props}: BentoCardActionProps) {
	return useRender({
		defaultTagName: "span",
		props: {
			...props,
			className: cn(styles.action, className),
			children: (
				<>
					{children}
					{arrow ? <ArrowRight className={styles.arrow} aria-hidden="true" size={16} strokeWidth={1.5} /> : null}
				</>
			),
		},
		render,
		state: {slot: "bento-card-action", interactive: Boolean(render)},
	});
}

export {
	BentoGrid,
	BentoItem,
	BentoCard,
	BentoCardHeader,
	BentoCardIcon,
	BentoCardTitle,
	BentoCardDescription,
	BentoCardMedia,
	BentoCardFooter,
	BentoCardAction,
	BentoCardTop,
	BentoCardArt,
};

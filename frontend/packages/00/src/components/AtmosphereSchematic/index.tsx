import type {CSSProperties, HTMLAttributes, ReactNode} from "react";
import {cn} from "../../utils";
import styles from "./schematic.module.css";

/*
 * No "use client": every part is markup and CSS, a Server Component renders it whole. The motion is CSS (keyframes of the loop
 * and of the hover), the pause and the off-screen stop come from custom properties the document sets (`--sch-state`), and the
 * only script that touches a schematic is the motion runtime, which marks the ones that are off screen (`data-a00-offscreen`).
 */

/** The colour of the lit parts: the ink of the page (default), the product signature, or one of the status colours of 3.3. */
export type SchematicAccent = "ink" | "signature" | "success" | "warning" | "info";
/** `loop`: the schematic moves by itself. `hover`: it rests as a poster and moves while the cell is hovered or focused. */
export type SchematicPlay = "loop" | "hover";

export type AtmosphereSchematicProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	children: ReactNode;
	/** The colour of the lit parts. Default `ink`: the schematic is monochrome; an accent is for the one thing that is happening. */
	accent?: SchematicAccent;
	/** Length of one cycle in seconds; every part of the schematic is timed from it, so they keep one rhythm. Default 4. */
	period?: number;
	/** `loop` (default) or `hover`. */
	play?: SchematicPlay;
	/** Makes the picture meaningful: `role="img"` and this label. Without it the schematic is decoration (`aria-hidden`). */
	label?: string;
};

/**
 * The stage of a schematic illustration (00.md 20.12): a small picture of what a feature does, composed of the abstract parts of
 * this file (a waveform with a playhead, lines with sliders, chips with a hopping selection, a timeline, a checklist ticking, bars,
 * a line drawing itself ...). Drawn in the ink of the page at four strengths, so it works on paper and on an ink panel and in a
 * tinted cell alike; one accent for the thing that moves.
 *
 * It rests as a complete picture (the poster) under reduced motion, in print and without script. A `loop` schematic moves
 * calmly by itself, and under the cursor the lit parts come up; both stop under the global pause and while the schematic
 * is off screen. Nothing in it takes the pointer or the focus. Put it in `BentoCardArt`, in a hero, in a window.
 */
export function AtmosphereSchematic({
	children,
	accent = "ink",
	period = 4,
	play = "loop",
	label,
	className,
	style,
	...props
}: AtmosphereSchematicProps) {
	const inline: CSSProperties & {"--sch-period"?: string} = {...style};
	if (Number.isFinite(period) && period > 0) inline["--sch-period"] = `${period}s`;
	return (
		<div
			{...props}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
			data-slot="schematic"
			data-accent={accent}
			data-play={play}
			className={cn(styles.root, className)}
			style={inline}
		>
			{children}
		</div>
	);
}

/** Integer noise (no `Math.sin`: the server and the browser must write the same numbers). 0 to 1. */
function noise(index: number, seed: number): number {
	let value = Math.imul(index + 1, 374761393) + Math.imul(seed + 11, 668265263);
	value = Math.imul(value ^ (value >>> 13), 1274126177);
	value ^= value >>> 16;
	return ((value >>> 0) % 1000) / 1000;
}

const px = (value: number) => `${Math.round(value * 100) / 100}`;

// -------------------------------------------------------------------------------------------------------------------
// Waveform
// -------------------------------------------------------------------------------------------------------------------

export type SchematicWaveProps = HTMLAttributes<HTMLDivElement> & {
	/** Bars. Default 27. */
	bars?: number;
	/** Another seed gives another voice. Default 1. */
	seed?: number;
	/** Height of the drawing in px. Default 88. */
	height?: number;
	/** Concentric rings that spread from the middle of the wave, as if a voice were being cloned. Default false. */
	rings?: boolean;
	/** The playhead that sweeps the wave and lights the bars it passes. Default true. */
	scan?: boolean;
};

/** A waveform of bars: a playhead sweeps it and lights each bar as it passes; optional rings spread from the middle. */
export function SchematicWave({bars = 27, seed = 1, height = 88, rings = false, scan = true, className, style, ...props}: SchematicWaveProps) {
	const count = Math.max(5, Math.min(61, Math.round(bars)));
	const lit = Math.round(count * 0.4);
	return (
		<div
			{...props}
			data-part="wave"
			className={cn(styles.wave, className)}
			style={{"--sch-h": `${height}px`, "--n": count, ...style} as CSSProperties}
		>
			<div className={styles.waveBars}>
				{Array.from({length: count}, (_, index) => {
					const envelope = 0.3 + 0.7 * Math.sin((Math.PI * (index + 0.5)) / count);
					const amplitude = Math.max(0.1, envelope * (0.42 + 0.58 * noise(index, seed)));
					return <i key={index} className={styles.waveBar} data-lit={index < lit ? "" : undefined} style={{"--i": index, "--a": px(amplitude)} as CSSProperties} />;
				})}
			</div>
			{rings ? (
				<span className={styles.waveRings}>
					<b />
					<b />
					<b />
				</span>
			) : null}
			{scan ? (
				<span className={styles.waveScan}>
					<i />
				</span>
			) : null}
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// Lines and sliders
// -------------------------------------------------------------------------------------------------------------------

export type SchematicLinesProps = HTMLAttributes<HTMLDivElement> & {
	/** Text lines (a title, a subtitle, then plain lines). Default 2. */
	lines?: number;
	/** Rows with a dot that slides along a hairline. Default 3. */
	sliders?: number;
};

/** A few lines of text and rows with a dot that slides back and forth: a voice being described, a form being tuned. */
export function SchematicLines({lines = 2, sliders = 3, className, ...props}: SchematicLinesProps) {
	const stops: readonly (readonly [number, number])[] = [
		[0.34, 0.7],
		[0.62, 0.22],
		[0.2, 0.55],
		[0.7, 0.4],
	];
	return (
		<div {...props} data-part="lines" className={cn(styles.lines, className)}>
			{Array.from({length: Math.max(0, Math.min(4, Math.round(lines)))}, (_, index) => (
				<i key={index} className={styles.textLine} style={{"--w": index === 0 ? "82%" : index === 1 ? "46%" : "64%"} as CSSProperties} />
			))}
			{Array.from({length: Math.max(0, Math.min(4, Math.round(sliders)))}, (_, index) => {
				const [from, to] = stops[index % stops.length] ?? [0.3, 0.6];
				return (
					<span key={index} className={styles.slider} style={{"--i": index, "--x0": px(from * 100), "--x1": px(to * 100)} as CSSProperties}>
						<i className={styles.sliderLine} />
						<b className={styles.sliderDot} data-accent={index === 0 ? "" : undefined} />
					</span>
				);
			})}
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// Chips with a hopping selection
// -------------------------------------------------------------------------------------------------------------------

export type SchematicChipsProps = HTMLAttributes<HTMLDivElement> & {
	/** Columns. Default 3. */
	columns?: number;
	/** Rows. Default 2. */
	rows?: number;
};

/** A grid of chips (an avatar dot and two lines); the selection hops from chip to chip. */
export function SchematicChips({columns = 3, rows = 2, className, style, ...props}: SchematicChipsProps) {
	const cols = Math.max(1, Math.min(4, Math.round(columns)));
	const total = cols * Math.max(1, Math.min(3, Math.round(rows)));
	return (
		<div
			{...props}
			data-part="chips"
			data-slots={total}
			className={cn(styles.chips, className)}
			style={{"--cols": cols, ...style} as CSSProperties}
		>
			{Array.from({length: total}, (_, index) => (
				<span key={index} className={styles.chip} data-selected={index === Math.min(1, total - 1) ? "" : undefined} style={{"--i": index, "--n": total} as CSSProperties}>
					<b className={styles.chipDot} />
					<i className={styles.chipLines}>
						<u />
						<u />
					</i>
				</span>
			))}
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// Timeline
// -------------------------------------------------------------------------------------------------------------------

export type SchematicTimelineProps = HTMLAttributes<HTMLDivElement> & {
	/** Relative widths of the segments of a row. Default `[3, 2, 5, 3]`. */
	segments?: readonly number[];
	/** Short labels that light in turn (languages, formats). Real strings, shown as they are. */
	chips?: readonly string[];
};

/** Two rows of segments (the source above, the result below in the accent) and a playhead that crosses them; chips light in turn above. */
export function SchematicTimeline({segments = [3, 2, 5, 3], chips, className, ...props}: SchematicTimelineProps) {
	const total = segments.reduce((sum, value) => sum + Math.max(0.2, value), 0);
	const row = (accent: boolean) => (
		<div className={styles.timelineRow} data-accent={accent ? "" : undefined}>
			{segments.map((value, index) => (
				<i key={index} className={styles.segment} style={{flexGrow: Math.max(0.2, value) / total * 100}} />
			))}
		</div>
	);
	return (
		<div {...props} data-part="timeline" className={cn(styles.timeline, className)}>
			{chips?.length ? (
				<div className={styles.timelineChips} data-slots={Math.min(chips.length, 10)}>
					{chips.slice(0, 10).map((chip, index) => (
						<span key={chip} className={styles.timelineChip} data-selected={index === 0 ? "" : undefined} style={{"--i": index} as CSSProperties}>
							{chip}
						</span>
					))}
				</div>
			) : null}
			<div className={styles.timelineBody}>
				{row(false)}
				{row(true)}
				<span className={styles.timelineScan}>
					<i />
				</span>
			</div>
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// Chat bubbles with a waveform
// -------------------------------------------------------------------------------------------------------------------

export type SchematicBubblesProps = HTMLAttributes<HTMLDivElement> & {
	/** Rows. Default 3. */
	rows?: number;
	seed?: number;
};

/** Chat rows with an avatar dot and a bubble that holds a small waveform; the row that speaks lights in turn. */
export function SchematicBubbles({rows = 3, seed = 3, className, ...props}: SchematicBubblesProps) {
	const count = Math.max(2, Math.min(4, Math.round(rows)));
	return (
		<div {...props} data-part="bubbles" data-slots={count} className={cn(styles.bubbles, className)}>
			{Array.from({length: count}, (_, index) => (
				<div key={index} className={styles.bubbleRow} data-end={index % 2 === 1 ? "" : undefined} style={{"--i": index} as CSSProperties}>
					<b className={styles.avatar} />
					<span className={styles.bubble} style={{"--w": index % 2 === 1 ? "78%" : index === 0 ? "70%" : "52%"} as CSSProperties}>
						<span className={styles.bubbleLit} />
						<span className={styles.bubbleBars}>
							{Array.from({length: 30}, (_, bar) => (
								<i key={bar} style={{"--a": px(0.2 + 0.8 * noise(bar + index * 30, seed))} as CSSProperties} />
							))}
						</span>
					</span>
				</div>
			))}
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// A feed of rows
// -------------------------------------------------------------------------------------------------------------------

export type SchematicFeedProps = HTMLAttributes<HTMLDivElement> & {
	/** Rows. Default 4. */
	rows?: number;
};

/**
 * A feed of rows (a status dot, two lines, a small pill): orders arriving, events in a log. The row that is lit takes the accent
 * and hops down the feed, one at a time.
 */
export function SchematicFeed({rows = 4, className, ...props}: SchematicFeedProps) {
	const count = Math.max(2, Math.min(6, Math.round(rows)));
	return (
		<div {...props} data-part="feed" data-slots={count} className={cn(styles.feed, className)}>
			{Array.from({length: count}, (_, index) => (
				<div key={index} className={styles.feedRow} data-selected={index === 1 ? "" : undefined} style={{"--i": index} as CSSProperties}>
					<b className={styles.feedDot} />
					<i className={styles.feedLines}>
						<u style={{"--w": index % 2 ? "72%" : "58%"} as CSSProperties} />
						<u />
					</i>
					<span className={styles.feedPill} />
				</div>
			))}
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// Checklist and progress
// -------------------------------------------------------------------------------------------------------------------

export type SchematicChecklistProps = HTMLAttributes<HTMLDivElement> & {
	/** Rows with a circle that ticks. Default 3. */
	rows?: number;
	/** An open book at the left. Default true. */
	book?: boolean;
};

/** An open book and a checklist: the ticks are uncovered by a sliding window in order, and a progress line below fills. */
export function SchematicChecklist({rows = 3, book = true, className, ...props}: SchematicChecklistProps) {
	const count = Math.max(2, Math.min(5, Math.round(rows)));
	return (
		<div {...props} data-part="checklist" className={cn(styles.checklist, className)}>
			{book ? (
				<span className={styles.book}>
					<i />
					<i />
				</span>
			) : null}
			<div className={styles.checkBody}>
				<ul className={styles.checkRows}>
					{Array.from({length: count}, (_, index) => (
						<li key={index} className={styles.checkRow} data-done={index < count - 1 ? "" : undefined} style={{"--i": index} as CSSProperties}>
							<i className={styles.checkLine} style={{"--w": index === 0 ? "74%" : index === 1 ? "58%" : "66%"} as CSSProperties} />
							<span className={styles.check}>
								<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
									<circle cx="8" cy="8" r="6.5" className={styles.checkRing} />
								</svg>
								<span className={styles.checkWipe} data-window="">
									<span className={styles.checkPlot}>
										<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
											<path d="M5.2 8.2l2 2 3.6-4" className={styles.checkMark} />
										</svg>
									</span>
								</span>
							</span>
						</li>
					))}
				</ul>
				<SchematicProgress value={0.55} />
			</div>
		</div>
	);
}

export type SchematicProgressProps = HTMLAttributes<HTMLDivElement> & {
	/** How far the line is filled at rest, 0 to 1. Default 0.6. */
	value?: number;
};

/** A thin progress line that fills and starts again. At rest it holds `value`. */
export function SchematicProgress({value = 0.6, className, style, ...props}: SchematicProgressProps) {
	const share = Math.max(0, Math.min(1, value));
	return (
		<div {...props} data-part="progress" className={cn(styles.progress, className)} style={{"--v": px(share), ...style} as CSSProperties}>
			<i />
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// Words with a moving highlight
// -------------------------------------------------------------------------------------------------------------------

export type SchematicWordsProps = HTMLAttributes<HTMLDivElement> & {
	/** Widths of the word pills, in order; they wrap into rows. Default: thirteen of different widths. */
	words?: readonly number[];
	/** A thin waveform with a playhead above the words. Default true. */
	wave?: boolean;
	seed?: number;
};

const defaultWords = [34, 52, 28, 44, 36, 30, 40, 26, 48, 34, 28, 42, 30];

/** A thin waveform with a playhead over rows of word pills; the highlighted word moves along the text, as in a transcript. */
export function SchematicWords({words = defaultWords, wave = true, seed = 5, className, ...props}: SchematicWordsProps) {
	const list = words.slice(0, 16);
	return (
		<div {...props} data-part="words" className={cn(styles.words, className)}>
			{wave ? (
				<div className={styles.wordsWave}>
					<div>
						{Array.from({length: 46}, (_, index) => (
							<i key={index} style={{"--a": px(0.2 + 0.8 * noise(index, seed))} as CSSProperties} />
						))}
					</div>
					<span className={styles.wordsScan}>
						<i />
					</span>
				</div>
			) : null}
			<div className={styles.wordsRow} data-slots={list.length}>
				{list.map((width, index) => (
					<i key={index} className={styles.word} data-selected={index === 2 ? "" : undefined} style={{"--i": index, "--w": `${width}px`} as CSSProperties} />
				))}
			</div>
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// Bars
// -------------------------------------------------------------------------------------------------------------------

export type SchematicBarsProps = HTMLAttributes<HTMLDivElement> & {
	/** Heights, 0 to 1, left to right. Default eight bars. */
	values?: readonly number[];
	/** Height of the chart in px. Default 88. */
	height?: number;
};

const defaultBars = [0.34, 0.52, 0.42, 0.68, 0.58, 0.82, 0.7, 0.94];

/** Bars that grow from the baseline when the cell comes into view and a highlight that hops along them (in a loop). */
export function SchematicBars({values = defaultBars, height = 88, className, style, ...props}: SchematicBarsProps) {
	const list = values.slice(0, 14);
	return (
		<div
			{...props}
			data-part="bars"
			data-slots={list.length}
			className={cn(styles.bars, className)}
			style={{"--sch-h": `${height}px`, ...style} as CSSProperties}
		>
			{list.map((value, index) => (
				<i key={index} className={styles.bar} data-selected={index === list.length - 2 ? "" : undefined} style={{"--i": index, "--a": px(Math.max(0.05, Math.min(1, value)))} as CSSProperties} />
			))}
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// A line that draws itself
// -------------------------------------------------------------------------------------------------------------------

export type SchematicDrawProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** The line as values 0 to 1, left to right. Default: a curve that rises. */
	values?: readonly number[];
	/** Height in px. Default 88. */
	height?: number;
	/** The area under the line, a soft wash. Default true. */
	area?: boolean;
	/** The point at the end of the line, pulsing. Default true. */
	head?: boolean;
};

const defaultCurve = [0.12, 0.16, 0.14, 0.26, 0.3, 0.28, 0.42, 0.5, 0.48, 0.66, 0.78, 0.9];

const W = 240;

/** A line chart that draws itself: on reveal once, in a loop schematic, again on hover in a hover schematic. Its end point pulses. */
export function SchematicDraw({values = defaultCurve, height = 88, area = true, head = true, className, style, ...props}: SchematicDrawProps) {
	const list = values.slice(0, 40);
	const h = 60;
	const points = list.map((value, index) => [list.length === 1 ? W / 2 : (index / (list.length - 1)) * W, 4 + (1 - Math.max(0, Math.min(1, value))) * (h - 8)] as const);
	const line = points.map(([x, y], index) => `${index ? "L" : "M"}${px(x)} ${px(y)}`).join(" ");
	const last = points[points.length - 1] ?? [W, h / 2];
	return (
		<div {...props} data-part="draw" className={cn(styles.draw, className)} style={{"--sch-h": `${height}px`, ...style} as CSSProperties}>
			<span className={styles.drawWipe} data-window="">
				<span className={styles.drawPlot}>
					<svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true" focusable="false">
						{area ? <path d={`${line} L${W} ${h} L0 ${h} Z`} className={styles.drawArea} /> : null}
						<path d={line} pathLength="1" className={styles.drawLine} vectorEffect="non-scaling-stroke" />
					</svg>
				</span>
			</span>
			{head ? (
				<span className={styles.drawHead} style={{"--hx": px(last[0] / W), "--hy": px(last[1] / h)} as CSSProperties}>
					<i />
				</span>
			) : null}
		</div>
	);
}

// -------------------------------------------------------------------------------------------------------------------
// Rings and a figure
// -------------------------------------------------------------------------------------------------------------------

export type SchematicRingsProps = HTMLAttributes<HTMLSpanElement> & {
	/** Diameter of the outer ring in px. Default 72. */
	size?: number;
};

/** Concentric rings that spread from a point and fade: a signal, a payment arriving, a pulse. */
export function SchematicRings({size = 72, className, style, ...props}: SchematicRingsProps) {
	return (
		<span {...props} data-part="rings" className={cn(styles.rings, className)} style={{"--sch-size": `${size}px`, ...style} as CSSProperties}>
			<b />
			<b />
			<b />
			<i />
		</span>
	);
}

export type SchematicFigureProps = HTMLAttributes<HTMLSpanElement>;

/**
 * A big figure with a slow sheen across its letters (a window of the full ink slides over the figure, which is ink at 78 %, 9 s, back
 * and forth, on the compositor). Unlike the rest of the kit it is real content, not decoration: it stays in the reading order and keeps
 * its text; the sheen only runs when motion is allowed, and the dimmest point of it is still ink at 78 %, large text above 3:1 on paper and on
 * an ink panel. The window carries a copy of the figure (`aria-hidden`, its text is in `data-text`, so it is not part of the text of the
 * page): the sheen needs the figure to be a plain string (a figure made of elements has no sheen).
 */
export function SchematicFigure({className, children, ...props}: SchematicFigureProps) {
	const text = typeof children === "string" ? children : null;
	return (
		<span {...props} data-slot="schematic-figure" data-sheen={text ? "" : undefined} className={cn(styles.figure, className)}>
			{children}
			{text ? (
				<i aria-hidden="true" data-window="" className={styles.sheen}>
					<i className={styles.sheenText} data-text={text} />
				</i>
			) : null}
		</span>
	);
}

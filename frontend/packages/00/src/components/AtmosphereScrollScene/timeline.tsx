"use client";

import {
	Children,
	Fragment,
	createContext,
	isValidElement,
	useContext,
	type CSSProperties,
	type HTMLAttributes,
	type ReactNode,
} from "react";
import {cn} from "../../utils";
import {AtmosphereSceneBar, type AtmosphereSceneBarProps} from "./parts";
import {AtmosphereScrollScene, AtmosphereSceneCount, type AtmosphereSceneCountProps, type AtmosphereScrollSceneProps} from "./scene";
import styles from "./timeline.module.css";

/*
 * The timeline mode of the scroll scene (00.md section 20.13): the axis is data.
 *
 * `AtmosphereTimelineScene` is `AtmosphereScrollScene` with a board in place of the free grid. The board is a row of units (hours, days,
 * steps, months: whatever the story is measured in) that is wider than the stage and pans toward the start edge while the page scrolls.
 * A marker, "now", stands still at a fixed place on the stage; the unit that is at the marker is the current one, the ones that went by
 * are past and recede, the ones to come are still to the end side. Every object of the scene (`AtmosphereTimelineItem`) is a child of the
 * unit it belongs to, so it has no place of its own: its place is its unit, a lane inside it and, if it lasts, a span of the next units.
 * It appears when its unit reaches the marker.
 *
 * Shares of the pinned scroll (0 to 1), with N units of weights w0 ... wN-1 (a unit is 1 wide unless `weight` says otherwise; an empty
 * unit is narrower, so time that passes with nothing in it passes fast):
 *
 *   lead                      the board stands with unit 0 at the marker
 *   lead + p(i) * step        unit i is at the marker (p(i) = w0 + ... + w(i-1), step = (1 - lead - tail) / p(N-1))
 *   1 - tail                  the last unit is at the marker, the board stops
 *   1                         the stage lets go
 *
 *   unit i turns current       lead + p(i) * step - wi * step / 2  to  lead + p(i) * step
 *   unit i becomes past        lead + p(i+1) * step - 0.4 * wi * step  to  lead + p(i+1) * step
 *   an item arrives            lead + (p(i) + at * wi) * step  to  + step / 2   (`at` is where inside the unit, 0 to 1)
 *   an item becomes past       the same, one step after the last unit it covers, but never before it has had `HOLD` of a step
 *                              (and, with a sticker, the sticker's pop) as a whole card: every item reaches full opacity
 *
 * Both engines of the scene work here: the browser's scroll-driven animations where there are some, the script's custom property
 * `--a00-scene-progress` elsewhere. Where the scene is not pinned (narrow or short window, reduced motion, no script, pause)
 * the same markup is a vertical timeline: the units are rows in the order of the data, the items stand under their unit, everything is
 * visible.
 */

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const clamp01 = (value: number) => clamp(value, 0, 1);
/** A share of the scroll as a CSS number (4 decimals are a pixel on a 10 000 px scroll). */
const share = (value: number) => String(Math.round(clamp01(value) * 10000) / 10000);

type TimelineStyle = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** An item stays whole for this share of a step after it has come, before it may start to recede (so that it is seen as it is). */
const HOLD = 0.15;
/** The share of a step a sticker takes to pop onto its item; it pops after the item is whole and must be done before the item recedes. */
const POP = 0.35;
/** How long an item takes to arrive, in shares of a step. */
const ARRIVE = 0.5;
/** How long it takes to recede, in shares of a step. */
const RECEDE = 0.4;
/** The narrowest and the widest a unit may be, in units. Narrower than this the label does not fit; wider than this the board is mostly one unit. */
const MIN_WEIGHT = 0.35;
const MAX_WEIGHT = 4;

/** How the shares of the scroll are cut: the number of units, the stand at the start and at the end, the length of one unit of weight 1, the widths. */
type TimelineMeta = {
	count: number;
	lead: number;
	tail: number;
	/** The share of the scroll that one unit of weight 1 takes. */
	step: number;
	/** The weight of every unit, clamped. */
	weights: number[];
	/** `starts[i]` is the weight before unit `i` (so the unit starts there on the board); `starts[count]` is the whole board. */
	starts: number[];
};
type UnitMeta = TimelineMeta & {index: number};
type ItemMeta = {
	/** The share where the item starts to arrive. */
	from: number;
	/** The share where it is whole. */
	to: number;
	/** The share where the unit after the last one it covers reaches the marker. */
	spanEnd: number;
	/** The length of one unit of weight 1 in shares. */
	step: number;
};

const TimelineContext = createContext<TimelineMeta | null>(null);
/** The place of a direct child of the scene in the row of units (what makes it a unit). */
const SlotContext = createContext<number | null>(null);

/** The weight a unit element asks for, read from the element the scene sees (a direct child, or inside a fragment). */
function weightOf(node: ReactNode): number {
	if (!isValidElement(node)) return 1;
	const value = Number((node.props as {weight?: unknown}).weight ?? 1);
	return Number.isFinite(value) ? clamp(value, MIN_WEIGHT, MAX_WEIGHT) : 1;
}
const UnitContext = createContext<UnitMeta | null>(null);
const ItemContext = createContext<ItemMeta | null>(null);

/** The fragments of `children`, flattened, with the empty ones gone: the units in the order of the data. */
function flatten(nodes: ReactNode): ReactNode[] {
	const out: ReactNode[] = [];
	for (const node of Children.toArray(nodes)) {
		if (isValidElement(node) && node.type === Fragment) out.push(...flatten((node.props as {children?: ReactNode}).children));
		else out.push(node);
	}
	return out;
}

export type AtmosphereTimelineSceneProps = Omit<AtmosphereScrollSceneProps, "children" | "columns" | "rows"> & {
	/** The units of the axis, `AtmosphereTimelineUnit`s in the order of the data (fragments are fine, nothing else is a unit). */
	children: ReactNode;
	/**
	 * What comes before the first unit: the heading of the scene and a line under it. It stands on the board to the start side of the
	 * first unit and goes off with it when the board pans; in the vertical timeline it is the first block. Put the real `h2` here.
	 */
	intro?: ReactNode;
	/**
	 * Where the marker stands, as a share of the width of the stage from the start edge (default 0.3). The stage keeps at least 280 px
	 * to the start side of it so that the intro fits.
	 */
	now?: number;
	/** The text on the marker (`"сейчас"`): decoration, `aria-hidden`; leave it out when the axis is not a clock. */
	nowLabel?: string;
	/** How many units are in view to the end side of the marker (default 2.6: the third one shows its beginning). A unit is never narrower than 240 px. */
	show?: number;
	/** How many lanes the units are cut into, top to bottom (default 3). An item takes one lane or several (`lane`, `laneSpan`). */
	lanes?: number;
	/** The share of the pinned scroll the board stands at the start, with the first unit at the marker (default 0.05). */
	lead?: number;
	/** The share it stands at the end, with the last unit at the marker and its items arriving (default 0.2). */
	tail?: number;
};

/**
 * A scroll scene whose axis is data (00.md section 20.13): `units` are the moments (hours, days, steps) and every object is anchored to
 * one of them. See the comment at the top of the file for the shares of the scroll; the passport has the recipe.
 *
 * Children are `AtmosphereTimelineUnit`s and nothing else: the API has no way to put an object "somewhere". The row of units is the
 * order of the data, the same in the pinned board and in the vertical timeline that is shown where the scene is not pinned.
 * Everything that holds for `AtmosphereScrollScene` holds here: `length`, `surface`, `engine`, the pause, the place
 * of the reader when the pin is switched. `useAtmosphereSceneProgress` and `AtmosphereSceneCount` work inside.
 */
export function AtmosphereTimelineScene({
	children,
	intro,
	now = 0.3,
	nowLabel,
	show = 2.6,
	lanes = 3,
	lead = 0.05,
	tail = 0.2,
	length,
	className,
	style,
	...props
}: AtmosphereTimelineSceneProps) {
	const units = flatten(children);
	const count = units.length;
	const start = clamp(lead, 0, 0.4);
	const end = clamp(tail, 0, 0.5);
	// The widths: a unit is one wide unless it says otherwise (an empty one is narrower). The board travels from the first unit at the marker
	// to the last one there, which is the weight of every unit but the last; one unit of weight 1 takes `step` of the pinned scroll.
	const weights = units.map(weightOf);
	const starts: number[] = [0];
	for (const weight of weights) starts.push(starts[starts.length - 1]! + weight);
	const travel = count > 1 ? starts[count - 1]! : 0;
	const step = (1 - start - end) / Math.max(count > 1 ? travel : 1, 0.001);
	const meta: TimelineMeta = {count, lead: start, tail: end, step, weights, starts};
	const inline: TimelineStyle = {...style};
	inline["--tl-units"] = Math.max(1, count);
	inline["--tl-total"] = Math.max(MIN_WEIGHT, starts[count] ?? 1);
	inline["--tl-travel"] = Math.round(travel * 1000) / 1000;
	inline["--tl-step"] = Math.round(step * 100000) / 100000;
	inline["--tl-lanes"] = Math.max(1, Math.round(lanes));
	inline["--tl-now"] = clamp(now, 0.1, 0.6);
	inline["--tl-show"] = Math.max(1, show);
	inline["--tl-lead"] = share(start);
	inline["--tl-tail"] = share(end);
	// A pace of about a third of a screen for a unit of weight 1, and room for the stand at the start and at the end.
	const pinned = length ?? clamp(0.3 * travel + 1.2, 2.5, 6);
	return (
		<AtmosphereScrollScene {...props} length={pinned} data-mode="timeline" className={cn(styles.root, className)} style={inline}>
			<TimelineContext.Provider value={meta}>
				<div data-slot="timeline-frame" className={styles.frame}>
					<div aria-hidden="true" data-slot="timeline-now" className={styles.marker}>
						{nowLabel ? <span className={styles.markerLabel}>{nowLabel}</span> : null}
					</div>
					<div data-slot="timeline-track" className={styles.track}>
						{intro ? (
							<div data-slot="timeline-intro" className={styles.intro}>
								{intro}
							</div>
						) : null}
						<ol data-slot="timeline-board" className={styles.board}>
							{units.map((unit, index) => (
								<SlotContext.Provider key={index} value={index}>
									{unit}
								</SlotContext.Provider>
							))}
						</ol>
					</div>
				</div>
			</TimelineContext.Provider>
		</AtmosphereScrollScene>
	);
}

export type AtmosphereTimelineUnitProps = Omit<HTMLAttributes<HTMLLIElement>, "children"> & {
	/** The name of the moment as the axis prints it: `"09:00"`, `"Пн"`, `"Шаг 1"`, `"Октябрь"`. Plain text, it is the heading of the unit for a reader. */
	label: ReactNode;
	/** A short line under the label (`"утро"`, `"следующий день"`); it is not part of the animation, keep it a few words. */
	caption?: ReactNode;
	/** The objects that happen in this moment: `AtmosphereTimelineItem`s, in the order they arrive. Leave it empty for a moment in which nothing happens (the unit stays on the axis). */
	children?: ReactNode;
	/**
	 * How wide the unit is on the board, and so how much of the scroll it takes, in units of the default one (default 1, from 0.35 to 4).
	 * Give a moment in which nothing happens 0.35 to 0.5 so that the time passes fast; give a busy one 1.25 or more. The scene reads it from
	 * the element it is given, so the unit has to be a direct child of the scene (or sit in a fragment there): a component that wraps a
	 * unit hides its `weight` from the scene, and the unit stays one wide.
	 */
	weight?: number;
};

/**
 * One unit of the axis: a moment, with everything that happens in it. Its place on the board is the order among its siblings, which
 * is the order of the data; its label is printed at its start edge. The unit that is at the marker is the current one (the label turns
 * to ink and the column is lit), the ones before it are past (the label recedes). Must be a child of `AtmosphereTimelineScene`.
 */
export function AtmosphereTimelineUnit({label, caption, children, weight, className, style, ...props}: AtmosphereTimelineUnitProps) {
	// The width is the one the scene read from this element (context below); the prop only keeps it out of the DOM attributes.
	void weight;
	const meta = useContext(TimelineContext);
	const index = useContext(SlotContext);
	if (!meta || index === null) throw new Error("AtmosphereTimelineUnit must be a child of AtmosphereTimelineScene.");
	const {count, lead, step, weights, starts} = meta;
	const first = index === 0;
	const last = index === count - 1;
	// The width the scene read from this element; the unit takes the scene's number so that the board and the shares always agree.
	const width = weights[index] ?? 1;
	const arrival = lead + (starts[index] ?? 0) * step;
	const own = width * step;
	// The unit turns current just before it reaches the marker and becomes past as the next one comes. The first one is current from the start.
	const inline: TimelineStyle = {...style};
	inline["--u-w"] = width;
	inline["--u-at"] = share(arrival);
	inline["--u-a0"] = first ? -1 : share(arrival - 0.5 * own);
	inline["--u-a1"] = first ? 0 : share(arrival);
	inline["--u-r0"] = last ? 2 : share(arrival + 0.6 * own);
	inline["--u-r1"] = last ? 3 : share(arrival + own);
	const empty = Children.toArray(children).length === 0;
	const value: UnitMeta = {...meta, index};
	return (
		<li
			{...props}
			data-slot="timeline-unit"
			data-first={first ? "" : undefined}
			data-last={last ? "" : undefined}
			data-empty={empty ? "" : undefined}
			className={cn(styles.unit, className)}
			style={inline}
		>
			<div data-slot="timeline-label" className={styles.head}>
				<span className={styles.label}>{label}</span>
				{caption ? <span className={styles.caption}>{caption}</span> : null}
			</div>
			{empty ? null : (
				<UnitContext.Provider value={value}>
					<div data-slot="timeline-items" className={styles.items}>
						{children}
					</div>
				</UnitContext.Provider>
			)}
		</li>
	);
}

type StickerCorner = "top-end" | "bottom-end" | "top-start" | "bottom-start";

export type AtmosphereTimelineItemProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	children?: ReactNode;
	/**
	 * The name of an object that lasts (`span` of 2 or more), printed above it. While the board pans, the object's own start edge goes off the
	 * stage long before the object does, and with it the title that stood there; the label stays at the start edge of the stage for as long as
	 * the object is on it, and rides away with the object's end edge at last. Plain text, the heading of the object for a reader (it is
	 * the first thing in the item, so do not repeat it in the card). In the vertical timeline it is simply the first line of the item.
	 */
	label?: ReactNode;
	/** The lane of the unit it stands in, from the top (1-based, default 1). */
	lane?: number;
	/** How many lanes it takes (default 1). */
	laneSpan?: number;
	/** How many units wide it is: an event that lasts covers the next units (default 1). It still belongs to the unit it starts in. */
	span?: number;
	/**
	 * Where inside its unit it arrives, 0 to 1 (default 0): the moment it happens. Items of one unit arrive in the order of their `at`;
	 * keep two items of a unit at least 0.25 apart so they do not arrive together. Only the order and the spacing matter, not the minutes.
	 */
	at?: number;
	/** How it arrives: `slide` (default, comes in from the side of the future), `rise`, `pop` or `fade`. */
	effect?: "slide" | "rise" | "pop" | "fade";
	/** The pose it rests in, in degrees (a vertical timeline does not turn). Default 0. */
	tilt?: number;
	/** Where it stands in its lanes (default `center`). */
	align?: "start" | "center" | "end" | "stretch";
	/**
	 * A pixel drawing stuck onto the item after it has arrived: an `AtmosphereIcon` (or a drawing of the product in the style of 00.md 9.1).
	 * It pops onto a corner of the item while the item is whole (the item holds until the drawing is on, then recedes). Decoration beside
	 * the object it is about; two per scene at most. A pixel drawing is never rotated (9.1), so by default it stands upright. The slot sets
	 * `data-a00-icons="still"`, so an `AtmosphereIcon` in it stands on its first frame with no `motion="never"`: a looping drawing beside a
	 * scene would count against the cycle budget (00.md 20.11).
	 */
	sticker?: ReactNode;
	/** The corner the sticker is stuck onto (default `top-end`). */
	stickerCorner?: StickerCorner;
	/** The pose of the sticker, in degrees (default 0: a pixel drawing is not turned, 00.md 9.1; the prop stays for drawings that may be). */
	stickerTilt?: number;
};

/**
 * One object of the scene, anchored to the unit it is in: a message, a card, a pill, a receipt. It appears when its unit reaches the
 * marker (`at` says where inside the unit), fades to a past state a step after the last unit it covers, and has no position of its own:
 * only a lane and a span. Keep controls out of it, as in a beat: it is transparent before its time and a control that cannot be seen
 * should not take the focus. Must be a child of `AtmosphereTimelineUnit`.
 */
export function AtmosphereTimelineItem({
	label,
	lane = 1,
	laneSpan = 1,
	span = 1,
	at = 0,
	effect = "slide",
	tilt = 0,
	align,
	sticker,
	stickerCorner = "top-end",
	stickerTilt = 0,
	className,
	style,
	children,
	...props
}: AtmosphereTimelineItemProps) {
	const unit = useContext(UnitContext);
	if (!unit) throw new Error("AtmosphereTimelineItem must be a child of AtmosphereTimelineUnit.");
	const {index, count, lead, step, weights, starts} = unit;
	const width = weights[index] ?? 1;
	const covers = Math.max(1, Math.round(span));
	const lastCovered = Math.min(count - 1, index + covers - 1);
	const passes = lastCovered < count - 1;
	// What the sticker needs after the item is whole: its pop (which must not be cut short by the recede, nor take place on a card that is
	// already leaving) and, as for every item, a short stand.
	const pop = sticker ? POP : 0;
	// The arrival: at the moment of the item inside its unit. An item that would arrive after the stage has let go (a late `at` in the
	// last unit with a short `tail`) is pulled back so that it is whole, with its sticker, by the end of the scroll.
	let from = lead + ((starts[index] ?? 0) + clamp01(at) * width) * step;
	let to = from + ARRIVE * step;
	const latest = 1 - pop * step;
	if (to > latest) {
		to = Math.max(latest, ARRIVE * step);
		from = to - ARRIVE * step;
	}
	from = clamp(from, 0, 0.999);
	to = clamp(to, from + 0.001, 1);
	// The recede: one step after the last unit it covers (as the unit after it comes to the marker), but not before it has been whole for
	// the stand (and the pop of its sticker). The way into the past always takes the same length of scroll.
	const spanEnd = lead + (starts[lastCovered + 1] ?? starts[count] ?? 1) * step;
	const receding = Math.max(spanEnd - RECEDE * step, to + (HOLD + pop) * step);
	const farEnd = Math.max(spanEnd, receding + RECEDE * step);
	const inline: TimelineStyle = {...style};
	inline["--beat-from"] = share(from);
	inline["--beat-to"] = share(to);
	if (effect === "slide") {
		inline["--beat-dx"] = "56px";
		inline["--beat-dy"] = "0px";
	} else if (effect === "rise") {
		inline["--beat-dx"] = "0px";
		inline["--beat-dy"] = "28px";
	}
	if (tilt) inline["--beat-tilt"] = `${tilt}deg`;
	// The units it covers, counted in the weights of the board (the ones past the last unit are one wide each: the item runs on).
	const covered = (starts[lastCovered + 1] ?? starts[count] ?? 0) - (starts[index] ?? 0) + (covers - (lastCovered - index + 1));
	inline["--item-lane"] = Math.max(1, Math.round(lane));
	inline["--item-lane-span"] = Math.max(1, Math.round(laneSpan));
	inline["--item-span"] = covers;
	inline["--item-weight"] = Math.round(covered * 1000) / 1000;
	inline["--item-prefix"] = Math.round((starts[index] ?? 0) * 1000) / 1000;
	inline["--u-r0"] = passes ? share(receding) : 2;
	inline["--u-r1"] = passes ? share(farEnd) : 3;
	const value: ItemMeta = {from, to, spanEnd, step};
	return (
		<div
			{...props}
			data-slot="scene-beat"
			data-effect={effect}
			data-side={effect === "slide" ? "end" : undefined}
			data-timeline-item=""
			data-align={align}
			data-passes={passes ? "" : undefined}
			data-labelled={label ? "" : undefined}
			className={cn(styles.item, className)}
			style={inline}
		>
			<ItemContext.Provider value={value}>
				<div data-slot="timeline-item-body" className={styles.body}>
					{label ? (
						<div data-slot="timeline-item-label" className={styles.stick}>
							<span className={styles.stickText}>{label}</span>
						</div>
					) : null}
					{children}
					{sticker ? (
						<span
							data-slot="scene-beat"
							data-effect="pop"
							data-sticker=""
							data-a00-icons="still"
							data-corner={stickerCorner}
							className={styles.sticker}
							style={
								{
									"--beat-from": share(to),
									"--beat-to": share(to + POP * step),
									"--sticker-tilt": `${stickerTilt}deg`,
								} as TimelineStyle
							}
						>
							{sticker}
						</span>
					) : null}
				</div>
			</ItemContext.Provider>
		</div>
	);
}

export type AtmosphereTimelineCountProps = Omit<AtmosphereSceneCountProps, "from" | "to">;

/**
 * A number that counts up while its item arrives (and one step after it): `AtmosphereSceneCount` with the range taken from the item it
 * is in, so the number has no share of the scroll to remember. Same formatting rules as `AtmosphereSceneCount`.
 */
export function AtmosphereTimelineCount(props: AtmosphereTimelineCountProps) {
	const item = useContext(ItemContext);
	if (!item) throw new Error("AtmosphereTimelineCount must be inside an AtmosphereTimelineItem.");
	return <AtmosphereSceneCount {...props} from={item.from} to={item.from + item.step} />;
}

export type AtmosphereTimelineBarProps = Omit<AtmosphereSceneBarProps, "from" | "to"> & {
	/**
	 * When the bar fills: while the item `arrival`s (default, a short fill) or during its whole `span` (a quantity that grows for as long as
	 * the event lasts, such as a delivery on its way).
	 */
	during?: "arrival" | "span";
};

/**
 * A real quantity filling inside an item, with its range taken from the item: `AtmosphereSceneBar` with `from` and `to` of the item
 * (`during="arrival"`) or of its whole span (`during="span"`). The value is the final fill, whatever the scroll has reached.
 */
export function AtmosphereTimelineBar({during = "arrival", ...props}: AtmosphereTimelineBarProps) {
	const item = useContext(ItemContext);
	if (!item) throw new Error("AtmosphereTimelineBar must be inside an AtmosphereTimelineItem.");
	const from = during === "span" ? item.from : item.from + 0.2 * item.step;
	const to = during === "span" ? Math.max(item.spanEnd, from + 0.01) : item.from + 1.2 * item.step;
	return <AtmosphereSceneBar {...props} from={from} to={to} />;
}


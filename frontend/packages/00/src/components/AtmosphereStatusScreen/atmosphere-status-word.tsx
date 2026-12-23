"use client";

import {useEffect, useId, useMemo, useRef, useState, type CSSProperties} from "react";
import {isAtmosphereMotionPaused, prefersReducedMotion, watchAtmosphereMotion} from "../../motion-gate";
import {cn} from "../../utils";
import {DEFAULT_EXIT_TARGET, EXIT, collectTargets, suckLetters} from "./atmosphere-status-exit";
import {
	AtmosphereStatusGlyph,
	AtmosphereStatusMorph,
	MORPH,
	type MorphKind,
} from "./atmosphere-status-morph";
import styles from "./atmosphere-status-screen.module.css";
/**
 * Rest between the end of one letter's morph and the start of the next. A morph takes `MORPH` and only one
 * letter is morphing at any moment, so the next one starts only when the one before is over; the beat also
 * covers the frame or two a morph needs to start after the state that mounts it.
 */
const GAP = 30;
const LETTER = MORPH + GAP;
/** Rest before the very first sweep, and the rest at the end of every sweep. */
const LEAD = 700;
const PAUSE = 1000;
/** Passed to the loop's timers as an argument (the callback ignores it) so a test can tell them from others. */
const LOOP_TIMER = "a00-status-loop";

/** `name`: the word turns into the name; `word`: back; `shimmer`: no name, every letter melts into itself. */
type Sweep = "idle" | "name" | "word" | "shimmer";
/**
 * What one cell shows. `kind` is the morph it is in (null: at rest; the cell reports it as `data-face`,
 * `display` or `morph`) and `from` the letter that morph starts from (null: it starts from nothing). `n`
 * counts morphs: the morph layers of the cell are keyed by it, so every morph mounts fresh layers and their
 * driver starts together with them, with no timer to clean up after.
 */
type Cell = {char: string; on: boolean; kind: MorphKind | null; from: string | null; n: number};
type Snapshot = {cells: Cell[]; sweep: Sweep};
type Op = {
	at: number;
	sweep: Sweep;
	index: number;
	char: string;
	on: boolean;
	/** The morph that starts (null: the morph of this cell is over and it rests). */
	kind: MorphKind | null;
};

export type AtmosphereStatusWordProps = {
	/** The word as the screen shows it at rest. Normal case; the CSS sets it in capitals. */
	word: string;
	/** The name the word melts into, letter by letter, and back. Without it every letter melts into itself. */
	name?: string;
	/** The screen is leaving: the loop stops and the letters are sucked into the menu. */
	exiting?: boolean;
	/** Selector of the targets the letters go to; the visible ones, in document order. */
	exitTarget?: string;
	/** Called once, when the letters have landed (or the fallback fade is over). */
	onExited?: () => void;
	className?: string;
};

const chars = (text: string) => Array.from(text.trim());

function restCells(word: string[], count: number): Cell[] {
	return Array.from({length: count}, (_, i) => ({
		char: word[i] ?? "",
		on: i < word.length,
		kind: null,
		from: null,
		n: 0,
	}));
}

/**
 * The whole loop as a list of timed changes of single cells. With a name there are two sweeps: the word
 * melts into the name, one letter at a time, left to right, every letter straight into the display glyph of
 * the name's letter; after a pause the name melts back into the word the same way. Without a name there is
 * one sweep, every letter melting into itself (a shimmer). One letter at a time: the morphs are laid end to
 * end, `LETTER` apart, so a letter's morph is over before the next one's begins and at most one cell is
 * morphing at any moment. A cell beyond the shorter word takes its turn like the others: in the sweep that
 * leaves it without a letter it melts away into nothing while its width glides to zero (it is kept with
 * its last letter so there is something to melt); in the sweep that needs it again it swells out of
 * nothing, from a droplet, while its width opens. Times are from the start of the first sweep; `length` is
 * the loop, trailing pause included.
 */
function buildLoop(word: string[], name: string[] | null): {ops: Op[]; length: number} {
	const count = Math.max(word.length, name?.length ?? 0);
	let cells = restCells(word, count).map(({char, on}) => ({char, on}));
	const ops: Op[] = [];
	let clock = 0;
	const sweep = (id: Exclude<Sweep, "idle">, target: string[]) => {
		let order = 0;
		let end = clock;
		const after = cells.map(cell => ({...cell}));
		cells.forEach((cell, i) => {
			const next = target[i];
			if (!cell.on && next === undefined) return;
			const start = clock + order * LETTER;
			order += 1;
			const kind: MorphKind = !cell.on
				? "grow"
				: next === undefined
					? "melt"
					: cell.char.toUpperCase() === next.toUpperCase()
						? "same"
						: "swap";
			// A letter that goes keeps its glyph for the melt; once it is gone the cell holds nothing.
			ops.push({
				at: start,
				sweep: id,
				index: i,
				char: next ?? cell.char,
				on: next !== undefined,
				kind,
			});
			ops.push({
				at: start + MORPH,
				sweep: id,
				index: i,
				char: next ?? "",
				on: next !== undefined,
				kind: null,
			});
			after[i] = {char: next ?? "", on: next !== undefined};
			end = Math.max(end, start + MORPH);
		});
		cells = after;
		clock = end + PAUSE;
	};
	if (name?.length) {
		sweep("name", name);
		sweep("word", word);
	} else {
		sweep("shimmer", word);
	}
	ops.sort((a, b) => a.at - b.at);
	return {ops, length: clock};
}

function apply(snapshot: Snapshot, op: Op): Snapshot {
	const old = snapshot.cells[op.index];
	if (!old) return snapshot;
	const cells = snapshot.cells.slice();
	cells[op.index] = {
		char: op.char,
		on: op.on,
		kind: op.kind,
		from: op.kind === null || op.kind === "grow" ? null : old.char,
		n: op.kind === null ? old.n : old.n + 1,
	};
	return {cells, sweep: op.sweep};
}

/** The size at which the letters are measured, px: big enough that the advances are not rounded to whole pixels. */
const PROBE_SIZE = 200;
/** The length of the reference bar of the probe, px: an exact CSS size whose drawn width tells how far an ancestor scales the word. */
const REFERENCE_SIZE = 200;

/**
 * Advance of every letter in em of the display face, as the page draws it, or null when the word has no box (it is not rendered:
 * `display: none` above it, a tab that was never laid out) or the browser reports nothing. The letters are measured in the DOM, not on a
 * canvas: the word sets lining figures (`font-variant-numeric: lining-nums`, so that the zero of «0trace0» always reads as a zero), and canvas 2D
 * ignores that property, so its advances for 0 to 9 are those of the default figures of the face, which may not be the ones the page draws. A probe inherits the face,
 * the weight, the synthesis, the language and the figures from the word itself (it is its last child), is laid out once with one block span
 * per letter, read, and removed in the same call, so it never reaches a paint and no node that React owns is changed.
 *
 * `getBoundingClientRect()` is the box after the CSS transforms of every ancestor, and the word is measured once, so a word that is under a
 * scaled ancestor at that moment (the entrance of a reveal, a scaled preview frame) would keep wrong widths for the life of the screen. The
 * probe therefore carries a reference bar of an exact CSS width (`REFERENCE_SIZE` px): its drawn width over that size is the scale the
 * ancestors apply, and every advance is divided by it. A scale that is zero (or not a number) leaves nothing to read and gives null. A
 * rotation is not undone: a bounding box of a rotated word is not a width.
 */
function measureGlyphs(element: HTMLElement, letters: Iterable<string>): Record<string, number> | null {
	const list = [...letters];
	if (list.length === 0) return {};
	const probe = document.createElement("div");
	probe.setAttribute("aria-hidden", "true");
	Object.assign(probe.style, {
		position: "absolute",
		left: "0",
		top: "0",
		visibility: "hidden",
		pointerEvents: "none",
		fontSize: `${PROBE_SIZE}px`,
		lineHeight: "normal",
		letterSpacing: "0",
		textTransform: "none",
		whiteSpace: "pre",
	});
	const spans = list.map(letter => {
		const span = document.createElement("span");
		span.style.display = "block";
		span.style.width = "max-content";
		span.textContent = letter;
		return span;
	});
	const reference = document.createElement("div");
	reference.style.width = `${REFERENCE_SIZE}px`;
	reference.style.height = "0";
	probe.append(reference, ...spans);
	element.append(probe);
	let widths: Record<string, number> | null = null;
	try {
		const scale = reference.getBoundingClientRect().width / REFERENCE_SIZE;
		if (spans[0]!.getClientRects().length > 0 && scale > 0 && Number.isFinite(scale)) {
			const measured: Record<string, number> = {};
			let seen = false;
			spans.forEach((span, i) => {
				const width = span.getBoundingClientRect().width / scale / PROBE_SIZE;
				measured[list[i]!] = width;
				if (width > 0) seen = true;
			});
			if (seen) widths = measured;
		}
	} finally {
		probe.remove();
	}
	return widths;
}

/**
 * The animated word. The server HTML is the finished frame (the word at rest, one cell per letter), so
 * without JS, under reduced motion and on a page opened under the global pause that is what stays. After hydration and once the display face is
 * loaded the loop starts. Every cell is as wide as the display glyph of the letter it holds, measured
 * once in the DOM (the word has lining figures, which a canvas does not measure), so a change never moves a neighbour by
 * surprise and a letter change glides the width instead of jumping. A cell draws its letter as SVG text, and a change of letter is a liquid morph made of SVG only:
 * both glyphs (the display face, always) are stacked in the cell's SVG and cross-dissolve while an SVG filter
 * on their group (blur, alpha threshold, soft edge) melts the union and welds it back into solid ink, so one
 * letter turns straight into the other. The filter is on the active cell only and only for the length of its
 * morph. The loop waits while the tab is hidden, the word is out of view or the layer is paused, and ends
 * cleanly on unmount.
 * With `exiting` the loop stops and the letters are sucked into the menu as a liquid.
 */
export function AtmosphereStatusWord(props: AtmosphereStatusWordProps) {
	// A new word or name restarts the loop from a clean state.
	return <StatusWord key={`${props.word}\u0000${props.name ?? ""}`} {...props} />;
}

function StatusWord({
	word,
	name,
	exiting = false,
	exitTarget = DEFAULT_EXIT_TARGET,
	onExited,
	className,
}: AtmosphereStatusWordProps) {
	const ref = useRef<HTMLDivElement | null>(null);
	const morphId = `st-morph-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
	const wordChars = useMemo(() => chars(word), [word]);
	const nameChars = useMemo(() => (name?.trim() ? chars(name) : null), [name]);
	const count = Math.max(wordChars.length, nameChars?.length ?? 0);
	const rest = useMemo<Snapshot>(
		() => ({cells: restCells(wordChars, count), sweep: "idle"}),
		[wordChars, count]
	);
	const [widths, setWidths] = useState<Record<string, number> | null>(null);
	const [playing, setPlaying] = useState<Snapshot | null>(null);
	const [motion, setMotion] = useState<"static" | "running" | "paused">("static");
	const frame = playing ?? rest;
	const exited = useRef(onExited);
	useEffect(() => {
		exited.current = onExited;
	});

	// Measure the capitals of both words once the display face is in (in the DOM, with the lining figures the word draws).
	const sample = useMemo(
		() => [...new Set([...wordChars, ...(nameChars ?? [])])].map(c => c.toUpperCase()),
		[wordChars, nameChars]
	);
	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		let cancelled = false;
		let watcher: ResizeObserver | null = null;
		const unwatch = () => {
			watcher?.disconnect();
			watcher = null;
		};
		const run = () => {
			if (cancelled) return;
			const next = measureGlyphs(element, sample);
			if (!next) {
				// The word has no box yet (it is not rendered): the fallback text stays, and the letters are measured again as soon as
				// the word gets one. A measurement that is already there is kept.
				if (!watcher && typeof ResizeObserver !== "undefined") {
					watcher = new ResizeObserver(() => run());
					watcher.observe(element);
				}
				return;
			}
			unwatch();
			// Keep the same object when nothing changed, so a second font event does not restart the loop. The DOM rounds a box to 1/64 px
			// after the scale of the ancestors, so the same glyphs can come back a hair apart: a change under 0.001 em is no change.
			setWidths(prev =>
				prev && sample.every(letter => Math.abs((prev[letter] ?? 0) - (next[letter] ?? 0)) < 0.001) ? prev : next
			);
		};
		const fonts = document.fonts;
		if (!fonts) {
			run();
			return () => {
				cancelled = true;
				unwatch();
			};
		}
		const style = getComputedStyle(element);
		const load = fonts.load(`${style.fontWeight} 100px ${style.fontFamily}`, sample.join(""));
		Promise.all([fonts.ready, load]).then(run, run);
		fonts.addEventListener("loadingdone", run);
		return () => {
			cancelled = true;
			unwatch();
			fonts.removeEventListener("loadingdone", run);
		};
	}, [sample]);

	// The loop: a timer chain over the timed changes, paused by a hidden tab, an off-screen word or the global
	// pause of the layer (`data-a00-motion="paused"`) and stopped for good by the exit. Loop time runs from
	// `origin`; a pause remembers how far it got.
	useEffect(() => {
		const element = ref.current;
		if (!element || !widths || exiting) return;
		const loop = buildLoop(wordChars, nameChars);
		if (loop.ops.length === 0) return;
		let index = 0;
		let origin = 0;
		let progress = -LEAD;
		let timer = 0;
		let visible = true;
		let started = false;
		const stop = () => {
			window.clearTimeout(timer);
			timer = 0;
		};
		const wait = () => {
			const op = loop.ops[index];
			if (!op) return;
			timer = window.setTimeout(fire, Math.max(0, origin + op.at - performance.now()), LOOP_TIMER);
		};
		// Every change that is due goes in one update: a timer that ran late (a busy main thread) never
		// leaves a half-done turn on screen, so two cells cannot overlap in state.
		const fire = () => {
			const now = performance.now();
			const due: Op[] = [];
			for (;;) {
				const op = loop.ops[index];
				if (!op || (due.length > 0 && origin + op.at > now)) break;
				due.push(op);
				index += 1;
				if (index >= loop.ops.length) {
					index = 0;
					origin += loop.length;
				}
			}
			if (due.length > 0) setPlaying(prev => due.reduce(apply, prev ?? rest));
			wait();
		};
		const sync = () => {
			if (started) progress = performance.now() - origin;
			stop();
			if (prefersReducedMotion()) {
				index = 0;
				progress = -LEAD;
				started = false;
				setPlaying(null);
				setMotion("static");
			} else if (document.hidden || !visible || isAtmosphereMotionPaused(element)) {
				setMotion("paused");
			} else {
				setMotion("running");
				origin = performance.now() - progress;
				started = true;
				wait();
			}
		};
		const observer =
			typeof IntersectionObserver === "undefined"
				? null
				: new IntersectionObserver(entries => {
						const entry = entries[entries.length - 1];
						if (!entry) return;
						visible = entry.isIntersecting;
						sync();
					});
		setPlaying(null);
		observer?.observe(element);
		document.addEventListener("visibilitychange", sync);
		const unwatch = watchAtmosphereMotion(element, sync);
		if (!observer) sync();
		return () => {
			stop();
			observer?.disconnect();
			document.removeEventListener("visibilitychange", sync);
			unwatch();
		};
	}, [widths, wordChars, nameChars, rest, exiting]);

	// The exit: the letters melt and are sucked into the menu; with nowhere to go (no visible target,
	// reduced motion, the global pause) the screen only fades. Either way `onExited` is called once, and at the latest
	// `EXIT.safety` ms after the start.
	useEffect(() => {
		const element = ref.current;
		if (!exiting || !element) return;
		const screen = element.closest<HTMLElement>("[data-atmosphere-status]");
		const timers = new Set<number>();
		let flow: {cancel: () => void} | null = null;
		let over = false;
		let dead = false;
		const later = (fn: () => void, delay: number) => {
			if (dead) return;
			const id = window.setTimeout(() => {
				timers.delete(id);
				fn();
			}, delay);
			timers.add(id);
		};
		const finish = () => {
			if (over) return;
			over = true;
			exited.current?.();
		};
		const fade = () => {
			screen?.setAttribute("data-exit-mode", "fade");
			later(finish, EXIT.fade + 30);
		};
		const start = (waited: number) => {
			const targets = collectTargets(exitTarget, screen);
			if (targets.length === 0) {
				if (waited < EXIT.grace) later(() => start(waited + 60), 60);
				else fade();
				return;
			}
			const launched = suckLetters(element, targets, screen);
			if (!launched) {
				fade();
				return;
			}
			flow = launched;
			screen?.setAttribute("data-exit-mode", "suck");
			void launched.finished.then(() => later(finish, 0));
		};
		later(finish, EXIT.safety);
		if (prefersReducedMotion() || isAtmosphereMotionPaused(element)) fade();
		else start(0);
		return () => {
			dead = true;
			for (const id of timers) window.clearTimeout(id);
			flow?.cancel();
			delete element.dataset.exit;
			screen?.removeAttribute("data-exit-mode");
		};
	}, [exiting, exitTarget]);

	// The widest the word gets over the whole loop, in em: every position takes the wider of its two letters.
	const fit = useMemo(() => {
		if (!widths) return undefined;
		let total = 0;
		for (let i = 0; i < count; i++) {
			total += Math.max(
				widths[(wordChars[i] ?? "").toUpperCase()] ?? 0,
				widths[(nameChars?.[i] ?? "").toUpperCase()] ?? 0
			);
		}
		return total;
	}, [widths, wordChars, nameChars, count]);

	const vars = {
		"--st-morph": `${MORPH}ms`,
		...(fit ? {"--st-fit-em": fit} : null),
	} as CSSProperties;

	return (
		<div
			ref={ref}
			className={cn(styles.word, className)}
			aria-hidden="true"
			data-status-word=""
			data-sweep={frame.sweep}
			data-motion={exiting ? "exiting" : motion}
			data-measured={widths ? "true" : undefined}
			style={vars}
		>
			{frame.cells.map((cell, i) => {
				const width = widths?.[cell.char.toUpperCase()];
				return (
					<span
						key={i}
						className={styles.cell}
						data-status-cell=""
						data-on={cell.on ? "true" : "false"}
						data-face={cell.kind ? "morph" : "display"}
						style={width === undefined ? undefined : ({"--w": width} as CSSProperties)}
					>
						{/* Sizes the cell, and is the letter, until the widths are measured (and without JS). */}
						<span className={styles.fallback} data-status-fallback="">
							{cell.char}
						</span>
						<svg
							className={styles.glyphs}
							data-status-glyphs=""
							data-morphing={cell.kind ? "true" : undefined}
							data-kind={cell.kind ?? undefined}
							overflow="visible"
							aria-hidden="true"
							focusable="false"
						>
							{cell.kind ? (
								<AtmosphereStatusMorph
									key={cell.n}
									id={`${morphId}-${i}`}
									kind={cell.kind}
									from={cell.from}
									to={cell.kind === "melt" ? null : cell.char}
								/>
							) : (
								<AtmosphereStatusGlyph char={cell.char} />
							)}
						</svg>
					</span>
				);
			})}
		</div>
	);
}

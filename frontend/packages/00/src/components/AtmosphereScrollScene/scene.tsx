"use client";

import {
	createContext,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type CSSProperties,
	type HTMLAttributes,
	type ReactNode,
} from "react";
import {isAtmosphereMotionPaused, watchAtmosphereMotion} from "../../motion-gate";
import {atmosphereInkSurfaceProps} from "../../ink-scope";
import {countText, parseCount} from "../../text-motion";
import {cn} from "../../utils";
import styles from "./scene.module.css";

/**
 * The conditions under which a scene is pinned. They are written twice, here for the script and in `scene.module.css` for the style
 * (a stylesheet cannot read a constant): the two must stay equal, and a test reads the computed style at several window sizes and
 * compares it with `data-pinned`. A narrow window has no room for a stage, a short one cannot hold its composition, reduced motion asks
 * for no movement, and a page whose script is off (`scripting: none`) gets the plain stacked version, complete.
 */
const PIN_QUERY = "screen and (min-width: 720px) and (min-height: 600px) and (prefers-reduced-motion: no-preference) and (scripting: enabled)";

/** The engine that drives the beats: scroll-driven animations of the browser (`native`) or a small script that writes a custom property (`js`). */
export type AtmosphereSceneEngine = "auto" | "native" | "js";

type SceneStore = {
	/** The progress of the pinned scroll, 0 to 1 (0 while the scene is not pinned). */
	get: () => number;
	/** Calls `listener` with the progress each time it changes; returns the function that stops it. */
	subscribe: (listener: (progress: number) => void) => () => void;
};

const SceneContext = createContext<SceneStore | null>(null);

/**
 * Follows the progress of the scene around it without re-rendering (00.md section 20.13): `onProgress` is called with a number from 0 to 1
 * each time the pinned scroll moves, and once with the current value when the scene starts to run. For a text or a drawing
 * that CSS cannot make (a counter). Nothing is called while the scene is not pinned (reduced motion, narrow screen, pause).
 */
export function useAtmosphereSceneProgress(onProgress: (progress: number) => void): void {
	const store = useContext(SceneContext);
	const callback = useRef(onProgress);
	useEffect(() => {
		callback.current = onProgress;
	});
	useEffect(() => {
		if (!store) return;
		return store.subscribe(progress => callback.current(progress));
	}, [store]);
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function supportsScrollTimeline(): boolean {
	return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("animation-timeline", "view()");
}

export type AtmosphereScrollSceneProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** The stage and everything on it: `AtmosphereSceneColumns`, `AtmosphereSceneRail` and `AtmosphereSceneBeat`s, in reading order. */
	children?: ReactNode;
	/**
	 * How many screens of scroll the stage stays pinned for (the pinned scroll). Default 2.5; a beat's `from` and `to` are shares of it.
	 * Longer for a scene with many beats; a screen per beat or two is a good pace.
	 */
	length?: number;
	/** The columns of the grid of the stage, and of the guides. Default 4. */
	columns?: number;
	/** The rows of the grid of the stage. Default 12. */
	rows?: number;
	/**
	 * What the stage looks like. `none` (default): nothing, the scene sits inside a panel (or any block) and the panel is the surface.
	 * `panel`: the stage is a panel of its own that stays pinned inside the bezel of `AtmosphereFrame` (the page around it
	 * shows the bezel at the top and the bottom), `tone` chooses paper or ink.
	 */
	surface?: "none" | "panel";
	/** For `surface="panel"`: `paper` (default) or `ink` (a dark stage that re-themes everything inside). */
	tone?: "paper" | "ink";
	/**
	 * The gap between the viewport and the pinned stage, in px (only for `surface="panel"`; `none` pins at the very top). Default: the
	 * gap of the frame (10 px, 8 under 960, 6 under 600), so the stage stays inside the bezel.
	 */
	inset?: number;
	/**
	 * `auto` (default): scroll-driven animations where the browser has them, the script elsewhere. `native` or `js` force one: `js`
	 * writes the progress into `--a00-scene-progress` on the root and is a way to look at the fallback.
	 */
	engine?: AtmosphereSceneEngine;
	/**
	 * Also write the progress (0 to 1, 4 decimals) into the custom property `--a00-scene-progress` of the root while the scene is
	 * pinned and on screen, for CSS of your own. Always on with `engine="js"`.
	 */
	exposeProgress?: boolean;
};

/**
 * A pinned scene driven by the scroll (00.md section 20.13; the model is the section of onetwobird.com where a stage
 * stays still while the page scrolls several screens and things appear, fill and fly in).
 *
 * The root is a tall track, the stage inside it is `position: sticky` for `length` screens, and the beats on the stage
 * (`AtmosphereSceneBeat`, `AtmosphereSceneBar`, `AtmosphereSceneRail`, `AtmosphereSceneCount`) each play during a share of that scroll. The
 * browser's scroll-driven animations (`animation-timeline` on a view timeline of the track, `animation-range: contain`) run on the
 * compositor, so the page stays smooth when the main thread is busy; where the browser has none a script reads the position on a
 * passive scroll listener (one `requestAnimationFrame` a frame, only while the scene is on screen) and writes
 * `--a00-scene-progress`, from which the same effects are computed in CSS.
 *
 * Under reduced motion, without script (`scripting: none`), under the global pause, and on a window narrower than
 * 720 px or shorter than 600 px there is no pin and no animation: the stage is a plain block, the beats are in their final state, one under
 * another in the order of the DOM. The reading order is the DOM order everywhere. Nothing is hidden without script. No ancestor of the scene
 * may clip with `overflow: hidden`, `auto` or `scroll` (that would break `sticky`); `overflow: clip` (the panels of the frame) is fine.
 */
export function AtmosphereScrollScene({
	length = 2.5,
	columns = 4,
	rows = 12,
	surface = "none",
	tone = "paper",
	inset,
	engine = "auto",
	exposeProgress = false,
	className,
	style,
	children,
	...props
}: AtmosphereScrollSceneProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const [resolved, setResolved] = useState<AtmosphereSceneEngine>(engine);
	const listeners = useRef(new Set<(progress: number) => void>());
	const progress = useRef(0);
	const store = useMemo<SceneStore>(
		() => ({
			get: () => progress.current,
			subscribe: listener => {
				listeners.current.add(listener);
				listener(progress.current);
				return () => {
					listeners.current.delete(listener);
				};
			},
		}),
		[]
	);

	useEffect(() => {
		setResolved(engine === "auto" ? (supportsScrollTimeline() ? "native" : "js") : engine);
	}, [engine]);

	useEffect(() => {
		const root = rootRef.current;
		const stage = stageRef.current;
		if (!root || !stage) return;
		const mode = engine === "auto" ? (supportsScrollTimeline() ? "native" : "js") : engine;
		const media = window.matchMedia(PIN_QUERY);
		let live = false;
		let visible = false;
		let attached = false;
		let frame = 0;
		let last = -1;
		let state = "";
		let distance = 0;
		let stuck = 0;
		// Where the reader was before a layout change (kept while the scene is near the window): the scroll position, the top of the track in
		// the document and its height. `keepPlace` needs the values from BEFORE the layout moved, and by the time the browser tells us the
		// track has changed size it has already clamped the scroll position, so they cannot be read then.
		let lastY = window.scrollY;
		let lastTop = 0;
		let lastHeight = 0;
		let tracking = false;
		let wasSticky = getComputedStyle(stage).position === "sticky";

		const measure = () => {
			distance = Math.max(0, root.offsetHeight - stage.offsetHeight);
			stuck = parseFloat(getComputedStyle(stage).top) || 0;
		};
		// The place of the track in the document from the layout (`offsetTop` up the chain), not from the box on the screen: a panel that
		// is scaled or shifted by the stack effect would give a box that is not where the layout is.
		const documentTop = () => {
			let y = 0;
			let node: HTMLElement | null = root;
			while (node) {
				y += node.offsetTop;
				const parent = node.offsetParent as HTMLElement | null;
				if (parent) y += parent.clientTop;
				node = parent;
			}
			return y;
		};
		const remember = () => {
			lastY = window.scrollY;
			lastTop = documentTop();
			lastHeight = root.offsetHeight;
		};
		const track = (on: boolean) => {
			if (on === tracking) return;
			tracking = on;
			if (on) {
				remember();
				window.addEventListener("scroll", remember, {passive: true});
			} else window.removeEventListener("scroll", remember);
		};
		/**
		 * The stage was pinned or released while the reader is inside or below the scene (the pause or reduced motion was switched,
		 * the window crossed the pin query): the track changed height by up to the whole pinned scroll, which is a jump of the page under
		 * the reader. The reader keeps their place: inside the scene by the share of the scroll they had covered (the beat they were on
		 * stays the beat they see, in the pinned track or in the stacked static layout), once the bottom of the track is in the window
		 * or above it by the height the scene lost or gained (the bottom edge keeps its place on the screen).
		 * Idempotent: if the browser's own scroll anchoring has already moved the page to the right place nothing is done.
		 */
		const keepPlace = () => {
			if (!tracking || !lastHeight) return;
			const s = lastY - lastTop;
			if (s <= 0) return;
			const viewport = window.innerHeight;
			const height = root.offsetHeight;
			const top = documentTop();
			let want: number;
			// The bottom of the track is already in the window (or above it): what the reader sees below the scene stays where it is, the
			// bottom edge of the track keeps its place on the screen. Otherwise the reader is inside the scene: the same share of it.
			if (s >= lastHeight - viewport) want = lastY + (height - lastHeight);
			else want = top + clamp01(s / Math.max(1, lastHeight - viewport)) * Math.max(0, height - viewport);
			want = Math.max(0, want);
			if (Math.abs(window.scrollY - want) > 1) window.scrollTo({top: want, left: window.scrollX, behavior: "instant"});
			remember();
		};
		const publish = (value: number) => {
			progress.current = value;
			listeners.current.forEach(listener => listener(value));
		};
		const compute = () => {
			frame = 0;
			if (!live) return;
			if (!distance) measure();
			const raw = distance > 0 ? (stuck - root.getBoundingClientRect().top) / distance : 0;
			const value = Math.round(clamp01(raw) * 10000) / 10000;
			const next = raw <= 0 ? "before" : raw >= 1 ? "after" : "pinned";
			if (next !== state) {
				state = next;
				root.setAttribute("data-state", next);
			}
			if (value === last) return;
			last = value;
			if (mode === "js" || exposeProgress) root.style.setProperty("--a00-scene-progress", String(value));
			publish(value);
		};
		const schedule = () => {
			if (!frame && live) frame = requestAnimationFrame(compute);
		};
		const attach = () => {
			const want = live && visible;
			if (want === attached) return;
			attached = want;
			// A hook for tests and for CSS of your own: the scroll listener is on only while the scene is pinned and near the window.
			root.toggleAttribute("data-listening", want);
			if (want) {
				window.addEventListener("scroll", schedule, {passive: true});
				measure();
				last = -1;
				schedule();
			} else {
				window.removeEventListener("scroll", schedule);
				if (frame) cancelAnimationFrame(frame);
				frame = 0;
			}
		};
		const update = () => {
			const could = mode === "js" || (mode === "native" && supportsScrollTimeline());
			const now = could && media.matches && !isAtmosphereMotionPaused(root);
			if (now === live) return;
			live = now;
			root.toggleAttribute("data-pinned", now);
			if (!now) {
				root.removeAttribute("data-state");
				root.style.removeProperty("--a00-scene-progress");
				state = "";
				last = -1;
				if (progress.current !== 0) publish(0);
			}
			attach();
			// Layout depends on the pin: measure again at the next scroll.
			distance = 0;
		};

		const observer = new IntersectionObserver(
			entries => {
				for (const entry of entries) visible = entry.isIntersecting;
				track(visible);
				attach();
			},
			{rootMargin: "200px 0px"}
		);
		observer.observe(root);
		const resize = new ResizeObserver(() => {
			distance = 0;
			last = -1;
			const sticky = getComputedStyle(stage).position === "sticky";
			if (sticky !== wasSticky) {
				wasSticky = sticky;
				keepPlace();
			} else if (tracking) remember();
			schedule();
		});
		resize.observe(root);
		resize.observe(stage);
		media.addEventListener("change", update);
		const unwatch = watchAtmosphereMotion(root, update);
		update();
		return () => {
			observer.disconnect();
			resize.disconnect();
			media.removeEventListener("change", update);
			unwatch();
			track(false);
			window.removeEventListener("scroll", schedule);
			if (frame) cancelAnimationFrame(frame);
			root.removeAttribute("data-pinned");
			root.removeAttribute("data-state");
			root.removeAttribute("data-listening");
			root.style.removeProperty("--a00-scene-progress");
			if (progress.current !== 0) publish(0);
		};
	}, [engine, exposeProgress]);

	const inline: CSSProperties & Record<`--${string}`, string | number | undefined> = {...style};
	inline["--scene-length"] = Math.max(0.5, length);
	inline["--scene-cols"] = Math.max(1, Math.round(columns));
	inline["--scene-rows"] = Math.max(1, Math.round(rows));
	if (surface === "panel" && inset !== undefined) inline["--scene-top"] = `${Math.max(0, inset)}px`;
	const stageClass = styles.stage;
	return (
		<SceneContext.Provider value={store}>
			<div
				{...props}
				ref={rootRef}
				// Everything on the stage has its own choreography: the entrances of the runtime stay away from it.
				data-a00-enter="none"
				data-slot="scroll-scene"
				data-engine={resolved}
				data-surface={surface}
				className={cn(styles.root, className)}
				style={inline}
			>
				<div
					ref={stageRef}
					data-slot="scroll-scene-stage"
					data-surface={surface}
					data-tone={tone}
					{...(surface === "panel" && tone === "ink" ? atmosphereInkSurfaceProps(stageClass) : {className: stageClass})}
				>
					<div data-slot="scroll-scene-canvas" className={styles.canvas}>
						{children}
					</div>
				</div>
			</div>
		</SceneContext.Provider>
	);
}

export type AtmosphereSceneCountProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
	/** The number as it is printed at the end, with its unit: `"184 600 ₽"`, `"12,5 %"`. The count keeps its formatting. */
	children: string;
	/** The share of the pinned scroll where the count starts. Default 0. */
	from?: number;
	/** The share where it reaches the printed number. Default: `from` plus 0.2. */
	to?: number;
};

/**
 * A number that counts up during its range of the scroll (00.md section 20.13) with the formatting of the printed text kept (groups of
 * thousands, the decimal separator, the unit). The printed number is always in the DOM for reading and selecting and keeps the width of
 * the box; the counted copy over it is `aria-hidden`. Where the scene is not pinned the printed number is simply shown. Needs a
 * scene around it; a number such as `01` (a leading zero) or text without a number is shown as it is.
 */
export function AtmosphereSceneCount({children, from = 0, to, className, ...props}: AtmosphereSceneCountProps) {
	const text = String(children ?? "");
	const live = useRef<HTMLSpanElement>(null);
	const store = useContext(SceneContext);
	const start = clamp01(from);
	const end = Math.max(start + 0.001, clamp01(to ?? start + 0.2));
	useEffect(() => {
		const element = live.current;
		const parts = parseCount(text);
		if (!store || !element || !parts) return;
		let shown = "";
		return store.subscribe(progress => {
			const out = countText(parts, clamp01((progress - start) / (end - start)));
			if (out === shown) return;
			shown = out;
			element.textContent = out;
		});
	}, [store, text, start, end]);
	return (
		<span {...props} data-slot="scene-count" className={cn(styles.count, className)}>
			<span className={styles.countFinal}>{text}</span>
			<span ref={live} aria-hidden="true" className={styles.countLive} />
		</span>
	);
}

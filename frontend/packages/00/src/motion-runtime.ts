import numeralStyles from "./components/AtmosphereNumeral/numeral.module.css";
import {ATMOSPHERE_MOTION_ATTRIBUTE, ATMOSPHERE_MOTION_PAUSED} from "./motion";
import {enterClass, magneticClass} from "./motion-layer";
import {countText, finishTextMotion, parseCount, runTextMotion, scrambleText} from "./text-motion";

/**
 * The motion runtime of the layer (00.md section 20.11): one small piece of script for the whole document, started once by
 * `AtmosphereMotionRuntime` (and so by `AtmosphereTheme`). It does the work that CSS cannot, with one observer of each kind
 * instead of a script per component:
 *
 *   - reveal: finds the panels, cards, windows, numerals and the headings inside panels, marks them (`data-a00-enter`), hides
 *     the cards, numerals and headings (through CSS, and only after this runtime has marked the document ready with `data-a00-rt`)
 *     and shows each once when it comes into view, a batch with a stagger. A panel or a window is a surface: it is marked and
 *     carries the state (`data-a00-in`) for the choreography inside it, but is never faded, moved or clipped. An element that is
 *     already above the viewport, or gets the focus, is shown at once. Two observers decide when an element is in view: the normal
 *     one, whose root is the viewport less its last 6 %, so that an entrance is seen and not spent on the edge of the screen; and a
 *     second one on the real viewport that shows an element once it is fully visible, for what never reaches the normal band (a bar
 *     fixed to the bottom edge, a short card at the very end of a page). Nothing inside a popup surface (`NOT_INSIDE`) enters. The
 *     CSS shows every hidden state in its final form on a printed page.
 *   - text: decodes an index numeral and counts a stat numeral up when it comes into view (the final text always stays in the
 *     DOM; the animated copy is an `aria-hidden` overlay). A numeral that is on the first screen when the runtime starts is not
 *     replayed (the server painted it, it stays), unless it asks for it with `data-a00-play="load"`.
 *   - micro (a fine pointer): one `pointermove` listener drives the sheen and the tilt of the holographic card, the spotlight of
 *     an ink panel, the light of a bento cell and the magnetic elements.
 *   - loops: marks the marquee, the schematics and the holographic cards that are off screen, so their CSS loops pause.
 *
 * Every part runs whenever the runtime is mounted, except under reduced motion; the parts that move things stop under the global
 * pause (`data-a00-motion="paused"`), and the pointer part needs a fine pointer. The runtime marks `<html>` with `data-a00-rt` when
 * it starts, so a page without script is never hidden, and removes the mark when the last instance stops. The runtime only reads and
 * writes attributes, classes and custom properties of elements it finds by `data-slot`; it never changes their content except the
 * overlay of a numeral.
 */

const READY = "data-a00-rt";
const ENTER = "data-a00-enter";
const IN = "data-a00-in";

/** What may enter: the surfaces and the figures of the layer, and the headings inside panels. */
const REVEAL =
	'[data-slot="panel"], [data-slot="window"], [data-slot="atmosphere-card"], [data-slot="card"], [data-slot="bento-card"], [data-slot="numeral"], [data-slot="panel"] :is(h1, h2)';
const NUMERAL = '[data-slot="numeral"]';
/** Elements that have a CSS loop and are paused off screen. */
const LOOPS = '[data-slot="marquee"], [data-tone="holo"], [data-slot="schematic"], [data-slot="schematic-figure"]';
const MAGNET = "[data-a00-magnetic]";
const ALL = `${REVEAL}, ${LOOPS}, ${MAGNET}`;

/**
 * The surfaces of the library that open on top of the page, by the `data-slot` of the part that holds their content. A card in one of
 * them never enters: the surface has an entrance of its own (`popupMotion`), and two entrances on top of each other are a flicker. Most
 * of these carry a role as well (`dialog`, `menu`, `listbox`), but not all: a hover card and the panel of a navigation menu have none,
 * and a role is a thing a host can override, so every popup of `src/ui` is listed by name. The list is explicit on purpose: the slots
 * that end in `-content` are not all popups (`frame-content` is the page itself, `carousel-content` a viewport, `card-content` a part
 * of a card). A new popup part is added here, in the same commit (00.md section 20.1, the passport of `AtmosphereMotionRuntime`).
 */
const POPUP_SLOTS = [
	"alert-dialog-content",
	"combobox-content",
	"context-menu-content",
	"context-menu-sub-content",
	"date-picker-content",
	"dialog-content",
	"drawer-popup",
	"dropdown-menu-content",
	"dropdown-menu-sub-content",
	"hover-card-content",
	"menubar-content",
	"menubar-sub-content",
	"navigation-menu-content",
	"navigation-menu-popup",
	"popover-content",
	"select-content",
	"sheet-content",
	"toast",
	"toast-viewport",
	"tooltip-content",
];

/** An element inside one of these never enters: it has its own entrance, or it is an overlay that opens by itself. */
const NOT_INSIDE = [
	'[data-a00-enter="none"]',
	"dialog",
	'[role="dialog"]',
	'[role="alertdialog"]',
	'[role="menu"]',
	'[role="listbox"]',
	'[role="tooltip"]',
	"[popover]",
	"[data-effect]",
	...POPUP_SLOTS.map(slot => `[data-slot="${slot}"]`),
].join(", ");

/** Delay between the elements of one batch that comes into view together, ms; the sixth and later share the last step. */
const STAGGER = 70;
const STAGGER_MAX = 7;
/** The stage after which an entrance is `done`: the longest entrance (900 ms), its largest delay and the draw of the marks. */
const ENTER_DONE = 900 + STAGGER * STAGGER_MAX + 1500;

const MAGNET_REACH = 80;
const MAGNET_MAX = 6;
/** The pull is this share of the distance to the resting centre, up to `MAGNET_MAX`: zero at the centre, 6 px from 20 px away. */
const MAGNET_GAIN = 0.3;
/** 1 inside the near part of the reach, easing to 0 at its edge (a smooth step), so the pull never jumps when the pointer enters or leaves. */
const magnetFade = (share: number) => {
	if (share <= 0.55) return 1;
	const t = Math.min(1, (share - 0.55) / 0.45);
	return 1 - t * t * (3 - 2 * t);
};

type Runtime = {refs: number; destroy: () => void};
let instance: Runtime | null = null;

/**
 * Starts the runtime of the document and returns the function that releases it. Safe to call from several components (a
 * count of users keeps one runtime), safe on the server (does nothing).
 */
export function startAtmosphereMotionRuntime(): () => void {
	if (typeof window === "undefined" || typeof document === "undefined") return () => {};
	if (!instance) instance = create();
	const current = instance;
	current.refs++;
	let released = false;
	return () => {
		if (released) return;
		released = true;
		current.refs--;
		if (current.refs <= 0 && instance === current) {
			current.destroy();
			instance = null;
		}
	};
}

function kindOf(element: Element): string {
	const slot = element.getAttribute("data-slot");
	if (slot === "panel") return "panel";
	if (slot === "window") return "window";
	if (slot === "numeral") return "numeral";
	if (slot === "atmosphere-card" || slot === "card" || slot === "bento-card") return "card";
	return "heading";
}

const byDocument = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

function create(): Runtime {
	const html = document.documentElement;
	const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
	const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
	const timers = new Set<number>();

	const paused = () => document.querySelector(`[${ATMOSPHERE_MOTION_ATTRIBUTE}="${ATMOSPHERE_MOTION_PAUSED}"]`) !== null;
	const later = (callback: () => void, ms: number) => {
		const id = window.setTimeout(() => {
			timers.delete(id);
			callback();
		}, ms);
		timers.add(id);
	};

	// -------------------------------------------------------------------------------------------------------------
	// reveal
	// -------------------------------------------------------------------------------------------------------------
	let revealIo: IntersectionObserver | null = null;
	/** The second observer, on the real viewport: it shows an element once it is fully visible (see `onEdge`). */
	let edgeIo: IntersectionObserver | null = null;

	const watch = (element: Element) => {
		revealIo?.observe(element);
		edgeIo?.observe(element);
	};
	const unwatch = (element: Element) => {
		revealIo?.unobserve(element);
		edgeIo?.unobserve(element);
	};

	const eligible = (element: Element) => {
		if (element.closest(NOT_INSIDE)) return false;
		// A panel or a card that holds an `AtmosphereReveal` (a hero, a scenario scene) has its own choreography: one entrance per screen.
		if (element.matches('[data-slot="panel"], [data-slot="atmosphere-card"], [data-slot="card"], [data-slot="bento-card"], [data-slot="window"]') && element.querySelector("[data-effect]")) return false;
		// A heading made of `AtmosphereWords` animates word by word.
		if (element.matches("h1, h2") && element.querySelector("[data-reveal]")) return false;
		return true;
	};
	/**
	 * True only during the first scan of the document, right after the runtime starts. What is on screen then was painted by the server
	 * and has been visible for as long as the script took to arrive: hiding it to play an entrance would be a flash, so it stays as
	 * it is (`instant`) and only what is below the fold waits for the scroll. Content that arrives later (a client navigation)
	 * is hidden before it is first painted and does play.
	 */
	let boot = false;
	/** Whether the element is on the first screen, or above it. Reads the layout: during the first scan every such read comes before the first write. */
	const onFirstScreen = (element: Element) => {
		const rect = element.getBoundingClientRect();
		return rect.bottom <= 0 || rect.top < window.innerHeight * 0.94;
	};
	/** Marks an element that may enter and either shows it at once (`early`) or hands it to the observers. Only writes. */
	const markReveal = (element: Element, early: boolean) => {
		if (!element.classList.contains(enterClass)) {
			element.classList.add(enterClass);
			element.setAttribute(ENTER, kindOf(element));
		}
		if (element.hasAttribute(IN)) return;
		if (early) {
			element.setAttribute(IN, "instant");
			return;
		}
		watch(element);
	};
	/** One element that arrived after the first scan: it is hidden before its first paint, and the observers decide when it plays. */
	const registerReveal = (element: Element) => {
		if (!revealIo || !element.matches(REVEAL) || !eligible(element)) return;
		markReveal(element, false);
	};
	/** Plays the elements that came into view together: a stagger in document order. */
	const show = (targets: Element[]) => {
		targets.sort(byDocument);
		targets.forEach((target, index) => {
			const delay = Math.min(index, STAGGER_MAX) * STAGGER;
			(target as HTMLElement).style.setProperty("--a00-enter-delay", `${delay}ms`);
			target.setAttribute(IN, "playing");
			unwatch(target);
			later(() => {
				if (target.getAttribute(IN) === "playing") target.setAttribute(IN, "done");
			}, ENTER_DONE);
		});
	};
	const onReveal = (entries: IntersectionObserverEntry[]) => {
		const ready: Element[] = [];
		for (const entry of entries) {
			const target = entry.target;
			if (target.hasAttribute(IN)) {
				unwatch(target);
				continue;
			}
			if (entry.isIntersecting) ready.push(target);
			else if (entry.rootBounds && entry.boundingClientRect.bottom <= entry.rootBounds.top) {
				// It is above the viewport already (a reload in the middle of the page, a jump to an anchor): nothing to play.
				target.setAttribute(IN, "instant");
				unwatch(target);
			}
		}
		show(ready);
	};
	/**
	 * The normal band stops 6 % short of the bottom of the screen, so that an entrance happens where it is seen. A box that lies wholly in
	 * that last 6 % (a bar fixed to the bottom edge, a short card at the very end of a page, which no scroll can lift out of it) never
	 * meets the band and would stay hidden for good. This observer has the real viewport as its root and a threshold of 1: an element that
	 * is fully visible is shown, whatever band it is in.
	 */
	const onEdge = (entries: IntersectionObserverEntry[]) => {
		const ready: Element[] = [];
		for (const entry of entries) {
			const target = entry.target;
			if (target.hasAttribute(IN)) unwatch(target);
			else if (entry.isIntersecting && entry.intersectionRatio >= 1) ready.push(target);
		}
		show(ready);
	};
	const onFocusIn = (event: FocusEvent) => {
		// Keyboard focus shows what it lands in, and what contains it, without waiting for the entrance.
		let element = (event.target as Element | null)?.closest?.(`[${ENTER}]:not([${IN}])`) ?? null;
		while (element) {
			element.setAttribute(IN, "instant");
			unwatch(element);
			element = element.parentElement?.closest(`[${ENTER}]:not([${IN}])`) ?? null;
		}
	};
	const startReveal = () => {
		if (revealIo || typeof IntersectionObserver === "undefined") return;
		revealIo = new IntersectionObserver(onReveal, {rootMargin: "0px 0px -6% 0px", threshold: 0});
		edgeIo = new IntersectionObserver(onEdge, {threshold: 1});
		// The elements of an earlier run play again (a return from reduced motion shows the effect).
		for (const element of Array.from(document.querySelectorAll(`.${enterClass}`))) {
			element.removeAttribute(IN);
			watch(element);
		}
		const found = Array.from(document.querySelectorAll(REVEAL)).filter(eligible);
		// The first scan reads where everything is before it writes anything. A mark written between two reads makes the browser lay the page
		// out again for the next one: with a thousand cards that is a stall of hundreds of milliseconds at hydration.
		const early = boot ? found.map(element => !element.hasAttribute(IN) && onFirstScreen(element)) : [];
		found.forEach((element, index) => markReveal(element, early[index] === true));
		document.addEventListener("focusin", onFocusIn, true);
	};
	const stopReveal = () => {
		revealIo?.disconnect();
		edgeIo?.disconnect();
		revealIo = null;
		edgeIo = null;
		document.removeEventListener("focusin", onFocusIn, true);
	};

	// -------------------------------------------------------------------------------------------------------------
	// text: decode of index numerals, count-up of stat numerals
	// -------------------------------------------------------------------------------------------------------------
	let textIo: IntersectionObserver | null = null;
	const TEXT_DONE = "data-a00-text-done";
	const TEXT = "data-a00-text";
	const PLAY = "data-a00-play";

	const registerNumeral = (element: Element) => {
		if (!textIo || !element.matches(NUMERAL) || element.hasAttribute(TEXT_DONE) || element.hasAttribute(TEXT)) return;
		if (boot) {
			// The first screen was painted by the server and has been read for as long as the script took to arrive: a number that
			// goes back to 0 and counts up again is a reset of what the visitor has seen. It stays as painted (done), unless the
			// numeral asks to run on load (`data-a00-play="load"`: the page hid it from the first paint, so nothing was seen).
			const rect = element.getBoundingClientRect();
			if (rect.bottom <= 0 || rect.top < window.innerHeight) {
				if (element.getAttribute(PLAY) === "load") runNumeral(element as HTMLElement);
				else element.setAttribute(TEXT_DONE, "");
				return;
			}
		}
		textIo.observe(element);
	};
	const runNumeral = (element: HTMLElement) => {
		if (element.hasAttribute(TEXT) || element.hasAttribute(TEXT_DONE)) return;
		const final = element.textContent ?? "";
		if (!final.trim()) return;
		const counted = element.getAttribute("data-tone") === "stat" ? parseCount(final) : null;
		const overlay = document.createElement("span");
		overlay.setAttribute("aria-hidden", "true");
		overlay.className = numeralStyles.anim ?? "";
		element.appendChild(overlay);
		element.setAttribute(TEXT, "run");
		runTextMotion(
			counted ? progress => countText(counted, progress) : (progress, tick) => scrambleText(final, progress, tick),
			counted ? 1300 : 850,
			text => {
				overlay.textContent = text;
			},
			() => {
				overlay.remove();
				element.removeAttribute(TEXT);
				element.setAttribute(TEXT_DONE, "");
			}
		);
	};
	/** `replay`: the numerals that already ran run again (a return from reduced motion shows the effect); a resume after a pause does not. */
	const startText = (replay: boolean) => {
		if (textIo || typeof IntersectionObserver === "undefined") return;
		textIo = new IntersectionObserver(
			entries => {
				for (const entry of entries) {
					if (!entry.isIntersecting) continue;
					textIo?.unobserve(entry.target);
					runNumeral(entry.target as HTMLElement);
				}
			},
			{threshold: 0.5}
		);
		for (const element of Array.from(document.querySelectorAll(NUMERAL))) {
			if (replay) element.removeAttribute(TEXT_DONE);
			registerNumeral(element);
		}
	};
	const stopText = () => {
		textIo?.disconnect();
		textIo = null;
		finishTextMotion();
	};

	// -------------------------------------------------------------------------------------------------------------
	// loops: CSS loops pause off screen
	// -------------------------------------------------------------------------------------------------------------
	let loopIo: IntersectionObserver | null = null;
	const registerLoop = (element: Element) => {
		if (loopIo && element.matches(LOOPS)) loopIo.observe(element);
	};
	const startLoops = () => {
		if (loopIo || typeof IntersectionObserver === "undefined") return;
		loopIo = new IntersectionObserver(
			entries => {
				for (const entry of entries) entry.target.toggleAttribute("data-a00-offscreen", !entry.isIntersecting);
			},
			{rootMargin: "80px"}
		);
		for (const element of Array.from(document.querySelectorAll(LOOPS))) registerLoop(element);
	};
	const stopLoops = () => {
		loopIo?.disconnect();
		loopIo = null;
		for (const element of Array.from(document.querySelectorAll("[data-a00-offscreen]"))) element.removeAttribute("data-a00-offscreen");
	};

	// -------------------------------------------------------------------------------------------------------------
	// micro: one pointer listener for the sheen, the tilt, the spotlight and the magnets
	// -------------------------------------------------------------------------------------------------------------
	let pointerOn = false;
	let pointerX = 0;
	let pointerY = 0;
	let pointerTarget: Element | null = null;
	let pointerFrame = 0;
	let holo: HTMLElement | null = null;
	let spot: HTMLElement | null = null;
	let glow: HTMLElement | null = null;
	const magnets = new Set<HTMLElement>();
	const pull = new Map<HTMLElement, {x: number; y: number; tx: number; ty: number}>();
	let magnetFrame = 0;

	const registerMagnet = (element: Element) => {
		if (!pointerOn || !element.matches(MAGNET) || !(element instanceof HTMLElement)) return;
		element.classList.add(magneticClass);
		magnets.add(element);
	};
	const setSurface = (current: HTMLElement | null, next: HTMLElement | null, tilt: boolean): HTMLElement | null => {
		if (current && current !== next) current.removeAttribute("data-a00-pointer");
		if (!next) return null;
		const rect = next.getBoundingClientRect();
		const x = pointerX - rect.left;
		const y = pointerY - rect.top;
		next.style.setProperty("--a00-px", `${x.toFixed(1)}px`);
		next.style.setProperty("--a00-py", `${y.toFixed(1)}px`);
		if (tilt && rect.width > 0 && rect.height > 0) {
			next.style.setProperty("--a00-tx", (x / rect.width - 0.5).toFixed(3));
			next.style.setProperty("--a00-ty", (y / rect.height - 0.5).toFixed(3));
		}
		next.setAttribute("data-a00-pointer", "");
		return next;
	};
	const aimMagnets = () => {
		for (const element of Array.from(magnets)) {
			if (!element.isConnected) {
				magnets.delete(element);
				pull.delete(element);
				continue;
			}
			let state = pull.get(element);
			if (!state) pull.set(element, (state = {x: 0, y: 0, tx: 0, ty: 0}));
			// The box already carries the offset the runtime wrote last (`state.x`, `state.y`: the transform is the only thing that
			// moves it), so the resting centre is the measured one minus that offset. Aimed at the displaced centre the element
			// chases its own shadow: the pointer is a pixel to the right of the new centre, the target flips sign, and the button
			// hunts left and right on every move.
			const rect = element.getBoundingClientRect();
			const dx = pointerX - (rect.left + rect.width / 2 - state.x);
			const dy = pointerY - (rect.top + rect.height / 2 - state.y);
			const reach = MAGNET_REACH + Math.max(rect.width, rect.height) / 2;
			const distance = Math.hypot(dx, dy);
			if (distance < reach && distance > 0) {
				// Continuous and zero at the centre (a third of the distance, up to the maximum), held while the pointer is near and
				// eased to nothing at the edge of the reach, so crossing the centre moves the element by a fraction of a pixel.
				const strength = Math.min(MAGNET_MAX, distance * MAGNET_GAIN) * magnetFade(distance / reach);
				state.tx = (dx / distance) * strength;
				state.ty = (dy / distance) * strength;
			} else {
				state.tx = 0;
				state.ty = 0;
			}
		}
		if (!magnetFrame) magnetFrame = requestAnimationFrame(stepMagnets);
	};
	const stepMagnets = () => {
		magnetFrame = 0;
		let moving = false;
		for (const [element, state] of pull) {
			state.x += (state.tx - state.x) * 0.18;
			state.y += (state.ty - state.y) * 0.18;
			if (Math.abs(state.tx - state.x) < 0.04 && Math.abs(state.ty - state.y) < 0.04) {
				state.x = state.tx;
				state.y = state.ty;
			} else moving = true;
			element.style.setProperty("--a00-mx", `${state.x.toFixed(2)}px`);
			element.style.setProperty("--a00-my", `${state.y.toFixed(2)}px`);
		}
		if (moving) magnetFrame = requestAnimationFrame(stepMagnets);
	};
	const applyPointer = () => {
		pointerFrame = 0;
		const target = pointerTarget;
		if (!target) return;
		const card = target.closest?.('[data-tone="holo"]') as HTMLElement | null;
		holo = setSurface(holo, card, true);
		const panel = target.closest?.('[data-slot="panel"][data-a00-surface="ink"]') as HTMLElement | null;
		spot = setSurface(spot, panel, false);
		// The cell of a bento grid lights up under the cursor (the glow and the lit edge are paint in its CSS).
		const cell = target.closest?.('[data-slot="bento-card"]') as HTMLElement | null;
		glow = setSurface(glow, cell, false);
		if (magnets.size) aimMagnets();
	};
	const onPointerMove = (event: PointerEvent) => {
		if (event.pointerType === "touch") return;
		pointerX = event.clientX;
		pointerY = event.clientY;
		pointerTarget = event.target as Element | null;
		if (!pointerFrame) pointerFrame = requestAnimationFrame(applyPointer);
	};
	const releasePointer = () => {
		pointerTarget = null;
		holo = setSurface(holo, null, true);
		spot = setSurface(spot, null, false);
		glow = setSurface(glow, null, false);
		// Magnets let go and spring back to rest.
		for (const state of pull.values()) {
			state.tx = 0;
			state.ty = 0;
		}
		if (pull.size && !magnetFrame) magnetFrame = requestAnimationFrame(stepMagnets);
	};
	const onPointerOut = (event: PointerEvent) => {
		// The pointer left the window (no element it went to).
		if (!event.relatedTarget) releasePointer();
	};
	const startPointer = () => {
		if (pointerOn) return;
		pointerOn = true;
		document.addEventListener("pointermove", onPointerMove, {passive: true});
		document.addEventListener("pointerout", onPointerOut, {passive: true});
		window.addEventListener("scroll", releasePointer, {passive: true});
		window.addEventListener("blur", releasePointer);
		for (const element of Array.from(document.querySelectorAll(MAGNET))) registerMagnet(element);
	};
	const stopPointer = () => {
		if (!pointerOn) return;
		pointerOn = false;
		document.removeEventListener("pointermove", onPointerMove);
		document.removeEventListener("pointerout", onPointerOut);
		window.removeEventListener("scroll", releasePointer);
		window.removeEventListener("blur", releasePointer);
		if (pointerFrame) cancelAnimationFrame(pointerFrame);
		if (magnetFrame) cancelAnimationFrame(magnetFrame);
		pointerFrame = 0;
		magnetFrame = 0;
		holo = setSurface(holo, null, true);
		spot = setSurface(spot, null, false);
		glow = setSurface(glow, null, false);
		for (const element of magnets) {
			element.style.removeProperty("--a00-mx");
			element.style.removeProperty("--a00-my");
		}
		magnets.clear();
		pull.clear();
	};

	// -------------------------------------------------------------------------------------------------------------
	// the document: what is added, what changes
	// -------------------------------------------------------------------------------------------------------------
	const scan = (root: Element) => {
		const found = root.matches(ALL) ? [root] : [];
		for (const element of found.concat(Array.from(root.querySelectorAll(ALL)))) {
			if (revealIo) registerReveal(element);
			if (textIo) registerNumeral(element);
			if (loopIo) registerLoop(element);
			if (pointerOn) registerMagnet(element);
		}
	};
	const forget = (root: Element) => {
		for (const element of [root, ...Array.from(root.querySelectorAll(ALL))]) {
			unwatch(element);
			textIo?.unobserve(element);
			loopIo?.unobserve(element);
			if (element instanceof HTMLElement && magnets.delete(element)) pull.delete(element);
		}
	};
	const content = new MutationObserver(records => {
		for (const record of records) {
			record.addedNodes.forEach(node => {
				if (node instanceof Element) scan(node);
			});
			record.removedNodes.forEach(node => {
				if (node instanceof Element && !node.isConnected) forget(node);
			});
		}
	});
	/** The observer of the content costs a scan of every inserted subtree, so it watches only while the parts that need it run (not under reduced motion). */
	let watching = false;
	const watchContent = (wanted: boolean) => {
		if (wanted === watching) return;
		watching = wanted;
		if (wanted) content.observe(document.body ?? html, {childList: true, subtree: true});
		else content.disconnect();
	};

	/** The document is marked ready as soon as the runtime runs: the CSS hides an element that is about to enter only under this mark. */
	const markReady = () => {
		if (!html.hasAttribute(READY)) html.setAttribute(READY, "");
	};
	let textArmed = false;
	/** Reads the pause, the pointer and the preference, and starts or stops every part accordingly. */
	const sync = () => {
		const still = reduced.matches;
		const hold = paused();
		markReady();
		watchContent(!still);
		if (!still) startReveal();
		else stopReveal();
		const wantText = !still;
		if (wantText && !hold) startText(!textArmed);
		else stopText();
		textArmed = wantText;
		if (!still) startLoops();
		else stopLoops();
		if (!still && !hold && fine.matches) startPointer();
		else stopPointer();
	};

	const attributes = new MutationObserver(sync);
	attributes.observe(document, {
		attributes: true,
		subtree: true,
		attributeFilter: [ATMOSPHERE_MOTION_ATTRIBUTE],
	});
	reduced.addEventListener("change", sync);
	fine.addEventListener("change", sync);
	boot = true;
	sync();
	boot = false;

	return {
		refs: 0,
		destroy() {
			attributes.disconnect();
			watchContent(false);
			reduced.removeEventListener("change", sync);
			fine.removeEventListener("change", sync);
			stopReveal();
			stopText();
			stopLoops();
			stopPointer();
			for (const id of timers) window.clearTimeout(id);
			timers.clear();
			html.removeAttribute(READY);
		},
	};
}

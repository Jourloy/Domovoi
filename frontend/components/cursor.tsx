"use client";

import {useEffect, useRef, useSyncExternalStore} from "react";
import {useAtmosphereMotion} from "@jourloy/00/components";
import {shapes, type Shape} from "./cursor-shapes";
import {clamp, dither} from "./landing-motion";
import {usePathname} from "./navigation";
import "./cursor.css";

/** Side of a cell in px: half a cell of the figures of the page. */
const CELL = 2;
/** The canvas in cells and the cell of it that lies under the mouse. The rest is room for the shadow. */
const SIDE = 44;
const AT = 15;
/** How far the shadow may fall behind, in cells. */
const REACH = 11;
const COLORS = ["pink", "yellow", "green", "blue", "lilac"];

const KEY = "domovoi-cursor";
const CHANGED = "domovoi-cursor-changed";

/** Pages with a pause of their own. The setting of the tracker does not reach them. */
const PUBLIC = ["/", "/login"];

function systemCursor(): boolean {
	try {
		return localStorage.getItem(KEY) === "system";
	} catch {
		return false;
	}
}

export function setSystemCursor(system: boolean) {
	try {
		if (system) localStorage.setItem(KEY, "system");
		else localStorage.removeItem(KEY);
	} catch {
		// Private mode: the choice cannot be kept.
	}
	window.dispatchEvent(new Event(CHANGED));
}

function watchSystemCursor(notify: () => void) {
	window.addEventListener(CHANGED, notify);
	window.addEventListener("storage", notify);
	return () => {
		window.removeEventListener(CHANGED, notify);
		window.removeEventListener("storage", notify);
	};
}

/** Has the person asked for the cursor of the system in the tracker? Kept in the browser, like the theme. */
export const useSystemCursor = () => useSyncExternalStore(watchSystemCursor, systemCursor, () => false);

/**
 * The cursor of the site: a small figure of the "Cast" edition. Paper with a line and a checked shadow that swings behind it;
 * over what can be pressed the colour pours in. Under the pause and reduced motion the browser shows its own.
 */
export function Cursor() {
	const canvas = useRef<HTMLCanvasElement>(null);
	const motion = useAtmosphereMotion();
	const system = useSystemCursor();
	const pathname = usePathname();
	const on = motion === "run" && (!system || PUBLIC.includes(pathname));
	useEffect(() => (on ? startCursor(canvas.current!) : undefined), [on]);
	// A popover, because only the top layer is above a video on the full screen.
	return <canvas ref={canvas} className="domovoi-cursor" popover="manual" aria-hidden="true" width={SIDE} height={SIDE} style={{width: SIDE * CELL, height: SIDE * CELL}} />;
}

/** Over a scroll bar the browser shows its own cursor whatever the page says. */
function onScrollBar(el: Element, x: number, y: number) {
	const page = document.documentElement;
	if (x >= page.clientWidth || y >= page.clientHeight) return true;
	if (!(el instanceof HTMLElement) || !el.clientWidth) return false;
	const {left, top} = el.getBoundingClientRect();
	return (
		(el.offsetWidth - el.clientWidth > el.clientLeft * 2 && x >= left + el.clientLeft + el.clientWidth) ||
		(el.offsetHeight - el.clientHeight > el.clientTop * 2 && y >= top + el.clientTop + el.clientHeight)
	);
}

function startCursor(canvas: HTMLCanvasElement): (() => void) | undefined {
	const pen = canvas.getContext("2d");
	if (!pen) return;
	const page = document.documentElement;
	const lost = new AbortController();
	const mouse = {x: 0, y: 0};
	const shadow = {x: 0, y: 0};
	let under: Element = page;
	let shape: Shape = "arrow";
	let pressed = false;
	let shown = false;
	/** How far the colour has poured over the paper. */
	let share = 0;
	let frame = 0;
	let before = 0;
	let painted = "";

	const look = () => {
		const asked = getComputedStyle(under).getPropertyValue("--cursor").trim();
		shape = asked === "grab" && pressed ? "grabbing" : asked in shapes ? (asked as Shape) : "arrow";
	};

	const paint = (time: number) => {
		const {at, rows} = shapes[shape];
		const lift = pressed ? 0 : 2;
		const lag = (axis: "x" | "y") => lift + Math.round(clamp((shadow[axis] - mouse[axis]) / CELL, -REACH, REACH));
		const [dx, dy] = [lag("x"), lag("y")];
		// The field drifts eight times a second, as on the page.
		const drift = share ? Math.floor(time / 125) * 0.05 : 0;
		const ink = under.closest('[data-a00-surface="ink"]');
		const night = Boolean(ink) || page.dataset.a00Theme === "dark";
		const style = getComputedStyle(ink ?? canvas);
		const color = (name: string) => style.getPropertyValue(`--a00-${name}`);
		const [line, paper, dark] = [color("ink"), color("sheet"), color("foil-ink")];
		const now = [shape, pressed, dx, dy, drift, share, line, paper].join();
		if (now === painted) return;
		painted = now;

		const foil = COLORS.map(name => color(`foil-${name}`));
		const field = (x: number, y: number) => {
			const place = (((mouse.y / 400 + drift + y * 0.13 + 0.7 * Math.sin(x * 0.28 + drift * 1.4)) % 5) + 5) % 5;
			const first = Math.floor(place);
			return foil[place - first > (threshold(x, y) + 0.5) / 16 ? (first + 1) % 5 : first]!;
		};
		const [left, top] = [AT - at[0]!, AT - at[1]!];
		const cells = rows.flatMap((row, y) => [...row].flatMap((mark, x) => (mark === " " ? [] : [{mark, x, y}])));
		pen.clearRect(0, 0, SIDE, SIDE);
		// The caret is a bare line: a shadow would lie over the letters.
		if (shape !== "text") {
			pen.globalAlpha = night ? 0.62 : 1;
			for (const {x, y} of cells) {
				if ((x + y) % 2) continue;
				pen.fillStyle = night ? field(x, y) : line;
				pen.fillRect(left + x + dx, top + y + dy, 1, 1);
			}
			pen.globalAlpha = 1;
		}
		for (const {mark, x, y} of cells) {
			// The colour pours from the cell that points.
			const front = share * 1.4 - Math.hypot(x - at[0]!, y - at[1]!) / 16;
			const coloured = front * 5 > (threshold(x, y) + 0.5) / 16;
			pen.fillStyle = mark === "#" ? (coloured ? dark : line) : coloured ? field(x, y) : paper;
			pen.fillRect(left + x, top + y, 1, 1);
		}
	};

	const draw = (time: number) => {
		frame = 0;
		const dt = before ? Math.min(0.05, (time - before) / 1000) : 0.016;
		before = time;
		const pull = 1 - Math.exp(-dt * 16);
		for (const axis of ["x", "y"] as const) {
			shadow[axis] += (mouse[axis] - shadow[axis]) * pull;
			if (Math.abs(mouse[axis] - shadow[axis]) < 0.5) shadow[axis] = mouse[axis];
		}
		const aim = shape === "arrow" || shape === "text" ? 0 : 1;
		share = aim ? Math.min(1, share + dt * 4) : Math.max(0, share - dt * 6);
		paint(time);
		if (share || shadow.x !== mouse.x || shadow.y !== mouse.y) wake();
		else before = 0;
	};
	const wake = () => {
		if (shown) frame ||= requestAnimationFrame(draw);
	};
	const hide = () => {
		if (!shown) return;
		shown = false;
		cancelAnimationFrame(frame);
		frame = before = 0;
		canvas.hidePopover();
	};

	const on = (target: EventTarget, name: string, act: (event: never) => void) =>
		target.addEventListener(name, act as EventListener, {passive: true, capture: true, signal: lost.signal});
	on(window, "pointermove", (event: PointerEvent) => {
		if (event.pointerType !== "mouse") {
			page.removeAttribute("data-domovoi-cursor");
			hide();
			return;
		}
		under = event.target instanceof Element ? event.target : page;
		Object.assign(mouse, {x: event.clientX, y: event.clientY});
		if (onScrollBar(under, mouse.x, mouse.y)) {
			hide();
			return;
		}
		look();
		canvas.style.transform = `translate(${Math.round(mouse.x) - AT * CELL}px, ${Math.round(mouse.y) - AT * CELL}px)`;
		if (!shown) {
			shown = true;
			page.setAttribute("data-domovoi-cursor", "");
			Object.assign(shadow, mouse);
			paint(event.timeStamp);
			canvas.showPopover();
		}
		wake();
	});
	// The page may change under a resting mouse.
	on(window, "pointerover", (event: PointerEvent) => {
		if (event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
		under = event.target;
		look();
		wake();
	});
	const press = (down: boolean) => () => {
		pressed = down;
		look();
		wake();
	};
	on(window, "pointerdown", press(true));
	on(window, "pointerup", press(false));
	on(window, "pointercancel", press(false));
	// The system draws what is dragged together with a cursor of its own, and typing hides the cursor until the mouse moves.
	on(window, "dragstart", hide);
	on(window, "beforeinput", hide);
	// Whatever has come to the top layer last covers the rest: the next move shows the cursor above it.
	on(document, "fullscreenchange", hide);
	page.addEventListener("pointerleave", hide, {signal: lost.signal});

	return () => {
		lost.abort();
		hide();
		page.removeAttribute("data-domovoi-cursor");
	};
}

const threshold = (x: number, y: number) => dither[(y % 4) * 4 + (x % 4)]!;

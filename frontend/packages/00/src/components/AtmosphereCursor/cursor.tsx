"use client";

import {useEffect, useRef} from "react";
import {useAtmosphereMotion} from "../../use-atmosphere-motion";
import styles from "./cursor.module.css";
import {shapes, type AtmosphereCursorShape} from "./shapes";

/** Side of a cell in px: half a cell of the figures of the cast. */
const CELL = 2;
/** The canvas in cells and the cell of it that lies under the mouse. The rest is room for the shadow. */
const SIDE = 44;
const AT = 15;
/** How far the shadow may fall behind, in cells. */
const REACH = 11;
const COLORS = ["pink", "yellow", "green", "blue", "lilac"];
/** The order in which the cells of a 4 × 4 square change where two colours meet. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export type AtmosphereCursorProps = {
	/** `false` gives the cursor of the system back: the choice of a person, which the product keeps. */
	enabled?: boolean;
};

/**
 * The cursor of a site: a small figure of the "Cast" edition (00.md section 20.18). Paper with a line and a checked shadow that
 * swings behind it; over what can be pressed the colour pours in. One for the whole site, inside `AtmosphereTheme`. Under the
 * pause and reduced motion, for a finger and without scripts the browser shows its own.
 */
export function AtmosphereCursor({enabled = true}: AtmosphereCursorProps) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const on = useAtmosphereMotion() === "run" && enabled;
	useEffect(() => (on ? startCursor(canvas.current!) : undefined), [on]);
	// A popover, because only the top layer is above a modal dialog and a video on the full screen.
	return (
		<canvas
			ref={canvas}
			className={styles.cursor}
			data-slot="cursor"
			popover="manual"
			aria-hidden="true"
			width={SIDE}
			height={SIDE}
			style={{width: SIDE * CELL, height: SIDE * CELL}}
		/>
	);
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
	if (!pen || !("showPopover" in canvas)) return;
	const page = document.documentElement;
	const lost = new AbortController();
	const mouse = {x: 0, y: 0};
	const shadow = {x: 0, y: 0};
	let under: Element = page;
	/** The dialog, the popover or the full screen the mouse is over. */
	let layer: Element | null = null;
	let shape: AtmosphereCursorShape = "arrow";
	let pressed = false;
	let shown = false;
	/** How far the colour has poured over the paper. */
	let share = 0;
	let frame = 0;
	let before = 0;
	let painted = "";

	const look = () => {
		const asked = getComputedStyle(under).getPropertyValue("--cursor").trim();
		shape = asked === "grab" && pressed ? "grabbing" : Object.hasOwn(shapes, asked) ? (asked as AtmosphereCursorShape) : "arrow";
	};

	/** What came to the top layer later lies above: the cursor goes there again. */
	const raise = () => {
		const now = under.closest(":modal, :popover-open");
		if (now === layer) return;
		layer = now;
		if (!shown) return;
		canvas.hidePopover();
		canvas.showPopover();
	};

	const paint = (time: number) => {
		const {at, rows} = shapes[shape];
		const lift = pressed ? 0 : 2;
		const lag = (axis: "x" | "y") => lift + Math.round(Math.max(-REACH, Math.min(REACH, (shadow[axis] - mouse[axis]) / CELL)));
		const [dx, dy] = [lag("x"), lag("y")];
		// The field drifts eight times a second, as on the page.
		const drift = share ? Math.floor(time / 125) * 0.05 : 0;
		const ink = under.closest('[data-a00-surface="ink"]');
		const night = Boolean(ink ?? under.closest('[data-a00-theme="dark"]'));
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
			page.classList.remove(styles.hidden!);
			hide();
			return;
		}
		under = event.target instanceof Element ? event.target : page;
		Object.assign(mouse, {x: event.clientX, y: event.clientY});
		if (onScrollBar(under, mouse.x, mouse.y)) {
			hide();
			return;
		}
		// First of all, because the shapes over buttons and fields come with it.
		if (!shown) page.classList.add(styles.hidden!);
		look();
		canvas.style.transform = `translate(${Math.round(mouse.x) - AT * CELL}px, ${Math.round(mouse.y) - AT * CELL}px)`;
		if (!shown) {
			shown = true;
			Object.assign(shadow, mouse);
			paint(event.timeStamp);
			canvas.showPopover();
		}
		raise();
		wake();
	});
	// The page may change under a resting mouse.
	on(window, "pointerover", (event: PointerEvent) => {
		if (event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
		under = event.target;
		look();
		raise();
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
	page.addEventListener("pointerleave", hide, {signal: lost.signal});

	return () => {
		lost.abort();
		hide();
		page.classList.remove(styles.hidden!);
	};
}

const threshold = (x: number, y: number) => BAYER[(y % 4) * 4 + (x % 4)]!;

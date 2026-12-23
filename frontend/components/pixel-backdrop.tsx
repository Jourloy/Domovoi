"use client";

import {useEffect, useRef} from "react";
import {useTheme} from "next-themes";
import styles from "./pixel-backdrop.module.css";

/** The side of a cell in CSS pixels. */
const CELL = 4;
/** Milliseconds between frames: the field changes slowly, so a few frames a second are enough. */
const FRAME = 125;
/** How far the noise drifts in a millisecond. */
const SPEED = 0.00005;
/** The tint of each tone: the pencil colour at these shares. */
const SHARES = [5, 9, 14];

/** The 8 × 8 Bayer matrix, thresholds in (0, 1). */
const BAYER = (() => {
	let matrix = [[0]];
	for (let size = 1; size < 8; size *= 2) {
		const next = Array.from({length: size * 2}, () => new Array<number>(size * 2).fill(0));
		for (let y = 0; y < size; y += 1) {
			for (let x = 0; x < size; x += 1) {
				const base = matrix[y][x] * 4;
				next[y][x] = base;
				next[y][x + size] = base + 2;
				next[y + size][x] = base + 3;
				next[y + size][x + size] = base + 1;
			}
		}
		matrix = next;
	}
	return Float32Array.from(matrix.flat(), value => (value + 0.5) / 64);
})();

function hash(x: number, y: number) {
	let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)) >>> 0;
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
	h ^= h >>> 13;
	return (h >>> 0) / 4294967296;
}

function noise(x: number, y: number) {
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	const fx = x - x0;
	const fy = y - y0;
	const u = fx * fx * (3 - 2 * fx);
	const v = fy * fy * (3 - 2 * fy);
	const a = hash(x0, y0);
	const b = hash(x0 + 1, y0);
	const c = hash(x0, y0 + 1);
	const d = hash(x0 + 1, y0 + 1);
	return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Tone 0–3 of every cell at a moment: violet clouds, thick at the top, that drift and thin out to nothing at the bottom. */
function paint(levels: Uint8Array, cols: number, rows: number, time: number) {
	for (let y = 0; y < rows; y += 1) {
		const fade = (1 - y / rows) ** 1.6;
		for (let x = 0; x < cols; x += 1) {
			const n = 0.65 * noise(x * 0.025 + time, y * 0.05 - time * 0.4) + 0.35 * noise(x * 0.06 - time * 0.7, y * 0.1 + time * 0.3);
			const value = fade * (0.25 + 0.75 * n) * 3.2;
			let level = Math.floor(value);
			if (value - level > BAYER[((y & 7) << 3) | (x & 7)]) level += 1;
			levels[y * cols + x] = level > 3 ? 3 : level;
		}
	}
}

/** The tones of the pencil, resolved by the browser. */
function readTones(root: HTMLElement) {
	return SHARES.map(share => {
		const probe = document.createElement("span");
		probe.style.color = `color-mix(in srgb, var(--a00-pencil) ${share}%, transparent)`;
		root.append(probe);
		const colour = getComputedStyle(probe).color;
		probe.remove();
		return colour;
	});
}

const still = () =>
	window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.a00Motion === "paused";

/**
 * A pixel field in the header at the top of the page that slowly shimmers (00.md §9.1: steps of one colour, no soft edge).
 * Under reduced motion and the pause of 00 it stands still. Decoration: no pointer, hidden from assistive technology.
 */
export function PixelBackdrop() {
	const {resolvedTheme} = useTheme();
	const rootRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const root = rootRef.current;
		const canvas = canvasRef.current;
		const context = canvas?.getContext("2d");
		if (!root || !canvas || !context) return;
		let frame = 0;
		let last = 0;
		let time = 0;
		let size = "";
		let cols = 0;
		let rows = 0;
		let levels = new Uint8Array(0);

		const draw = () => {
			const scale = window.devicePixelRatio || 1;
			// A cell is a whole number of device pixels, so all cells have one size.
			const device = Math.max(1, Math.round(CELL * scale));
			const width = root.clientWidth;
			const height = root.clientHeight;
			if (!width || !height) return;
			const next = `${width}x${height}@${device}`;
			if (next !== size) {
				size = next;
				cols = Math.ceil((width * scale) / device);
				rows = Math.ceil((height * scale) / device);
				levels = new Uint8Array(cols * rows);
				canvas.width = cols;
				canvas.height = rows;
				canvas.style.width = `${(cols * device) / scale}px`;
				canvas.style.height = `${(rows * device) / scale}px`;
			}
			paint(levels, cols, rows, time);
			const tones = readTones(root);
			context.clearRect(0, 0, cols, rows);
			for (let level = 1; level <= 3; level += 1) {
				context.fillStyle = tones[level - 1];
				context.beginPath();
				for (let y = 0; y < rows; y += 1) {
					let x = 0;
					while (x < cols) {
						if (levels[y * cols + x] !== level) {
							x += 1;
							continue;
						}
						let end = x + 1;
						while (end < cols && levels[y * cols + end] === level) end += 1;
						context.rect(x, y, end - x, 1);
						x = end;
					}
				}
				context.fill();
			}
		};

		const tick = (now: number) => {
			frame = window.requestAnimationFrame(tick);
			if (now - last < FRAME) return;
			if (last && !still()) time += (now - last) * SPEED;
			last = now;
			if (!still() || !size) draw();
		};
		frame = window.requestAnimationFrame(tick);
		const observer = new ResizeObserver(() => {
			size = "";
			draw();
		});
		observer.observe(root);
		return () => {
			window.cancelAnimationFrame(frame);
			observer.disconnect();
		};
	}, [resolvedTheme]);

	return (
		<div ref={rootRef} className={styles.root} aria-hidden="true">
			<canvas ref={canvasRef} className={styles.canvas} />
		</div>
	);
}

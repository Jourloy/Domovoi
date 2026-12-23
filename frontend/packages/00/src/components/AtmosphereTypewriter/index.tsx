"use client";

import {useEffect, useMemo, useRef, type HTMLAttributes} from "react";
import {glyphHash} from "../../glyph-field";
import {isAtmosphereMotionPaused, prefersReducedMotion, watchAtmosphereMotion} from "../../motion-gate";
import {cn} from "../../utils";
import styles from "./typewriter.module.css";

export type AtmosphereTypewriterProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
	/** One line, typed once. Use this or `phrases`. */
	text?: string;
	/**
	 * Several lines: each is typed, held, erased and replaced by the next, round and round. The first is the text that
	 * assistive technology reads and the static text of a page without the layer.
	 */
	phrases?: readonly string[];
	/** Milliseconds per typed character (with a small steady variation). Default 62. */
	speed?: number;
	/** Milliseconds per erased character. Default 34. */
	eraseSpeed?: number;
	/** How long a finished line stays, ms. Default 2000. */
	hold?: number;
	/** Pause before the first character, ms. Default 450. */
	delay?: number;
	/** Start over after the last line. Default: true with several phrases, false with one. */
	loop?: boolean;
	/** Show the caret. Default true. */
	caret?: boolean;
};

/**
 * Types a line with a caret in `--a00-signature` (00.md section 20.11): the typed word of a hero. It is an inline
 * fragment, `Принимайте <AtmosphereTypewriter phrases={[…]} />`: a piece of a sentence, not a heading of its own.
 *
 * The box is as wide as the widest line (measured in pixels, not in letters: every line is laid out invisibly in the same cell of
 * a grid) plus room for the caret, so nothing moves while it types (CLS 0) and the caret never lies over the word after it. The
 * full first line is the only real text in the DOM; the invisible lines and the typed copy are drawn from `data-text` by a
 * pseudo-element, so the text of the heading (copy, search, `textContent`) is not doubled. Under reduced motion it is that first
 * line as plain text, no caret. The page shows nothing in the word's place from the first paint until the script starts the typing
 * (the word does not appear whole and then vanish); a page without script shows the first line after 3 s. It stops under the
 * global pause (and shows the whole current line with a resting caret), off screen and in a hidden tab (and goes on from the same
 * character). Typing is a small timer, not a frame loop, and writes one attribute.
 */
export function AtmosphereTypewriter({
	text,
	phrases,
	speed = 62,
	eraseSpeed = 34,
	hold = 2000,
	delay = 450,
	loop,
	caret = true,
	className,
	...props
}: AtmosphereTypewriterProps) {
	const list = useMemo(() => (phrases?.length ? [...phrases] : text !== undefined ? [text] : [""]), [phrases, text]);
	const key = list.join("\u0000");
	const first = list[0] ?? "";
	const looping = loop ?? list.length > 1;
	const rootRef = useRef<HTMLSpanElement>(null);
	const typedRef = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const root = rootRef.current;
		const typed = typedRef.current;
		if (!root || !typed) return;
		const lines = key.split("\u0000").map(line => Array.from(line));
		let phrase = 0;
		let count = (lines[0] ?? []).length;
		type Mode = "static" | "start" | "typing" | "hold" | "erasing" | "next" | "done";
		let mode: Mode = "static";
		let timer = 0;
		let onScreen = true;
		const write = () => {
			typed.setAttribute("data-text", (lines[phrase] ?? []).slice(0, count).join(""));
		};
		const state = (value: string) => {
			root.dataset.state = value;
		};
		const stop = () => {
			window.clearTimeout(timer);
			timer = 0;
		};
		const after = (ms: number, next: () => void) => {
			timer = window.setTimeout(next, ms);
		};
		/** The whole line the typing is on (the one it is about to type, when it is between two lines), the caret at its end. */
		const finishLine = () => {
			if (mode === "next") phrase = (phrase + 1) % lines.length;
			count = (lines[phrase] ?? []).length;
			write();
			mode = looping ? "hold" : "done";
		};
		const step = () => {
			timer = 0;
			const line = lines[phrase] ?? [];
			if (mode === "start") {
				mode = "typing";
				state("typing");
				after(speed, step);
			} else if (mode === "typing") {
				if (count < line.length) {
					count++;
					write();
				}
				if (count >= line.length) {
					mode = looping ? "hold" : "done";
					state(looping ? "hold" : "idle");
					if (looping) after(hold, step);
				} else after(speed * (0.7 + 0.6 * glyphHash(count, phrase, 7)), step);
			} else if (mode === "hold") {
				mode = "erasing";
				state("erasing");
				after(eraseSpeed, step);
			} else if (mode === "erasing") {
				if (count > 0) {
					count--;
					write();
				}
				if (count <= 0) {
					mode = "next";
					state("hold");
					after(360, step);
				} else after(eraseSpeed, step);
			} else if (mode === "next") {
				phrase = (phrase + 1) % lines.length;
				mode = "typing";
				state("typing");
				after(speed, step);
			}
		};
		const evaluate = () => {
			stop();
			if (prefersReducedMotion()) {
				// Static: the first line, whole, no caret.
				phrase = 0;
				count = (lines[0] ?? []).length;
				write();
				mode = "static";
				state("static");
				return;
			}
			const paused = isAtmosphereMotionPaused(root);
			if (mode === "static") {
				phrase = 0;
				if (paused) {
					// The page opened paused: the pause shows the final state, the whole first line.
					finishLine();
				} else {
					count = 0;
					write();
					mode = "start";
					state("hold");
				}
			} else if (paused && mode !== "hold" && mode !== "done") {
				// A pause in the middle of typing or erasing: the line is finished at once, so the heading is never left half a word.
				finishLine();
			}
			if (paused) {
				state(mode === "done" ? "idle" : "held");
				return;
			}
			if (!onScreen || document.hidden) {
				state(mode === "done" ? "idle" : "held");
				return;
			}
			// Going on (first start, back on screen, resumed): the state follows the mode again, so the caret blinks only at rest.
			if (mode === "start") {
				state("hold");
				after(delay, step);
			} else if (mode === "typing") {
				state("typing");
				after(speed, step);
			} else if (mode === "hold") {
				state("hold");
				after(hold, step);
			} else if (mode === "erasing") {
				state("erasing");
				after(eraseSpeed, step);
			} else if (mode === "next") {
				state("hold");
				after(360, step);
			} else if (mode === "done") state("idle");
		};
		const visibility =
			typeof IntersectionObserver === "undefined"
				? null
				: new IntersectionObserver(entries => {
						onScreen = entries.some(entry => entry.isIntersecting);
						evaluate();
					});
		visibility?.observe(root);
		document.addEventListener("visibilitychange", evaluate);
		const unwatch = watchAtmosphereMotion(root, evaluate);
		evaluate();
		return () => {
			stop();
			visibility?.disconnect();
			document.removeEventListener("visibilitychange", evaluate);
			unwatch();
			delete root.dataset.state;
			typed.setAttribute("data-text", lines[0]?.join("") ?? "");
		};
	}, [key, speed, eraseSpeed, hold, delay, looping]);
	return (
		<span
			{...props}
			ref={rootRef}
			data-slot="typewriter"
			data-state="static"
			data-caret={caret ? "" : undefined}
			className={cn(styles.root, className)}
		>
			<span className={styles.text}>{first}</span>
			<span className={styles.ghost} aria-hidden="true">
				{/* `bdi`, not `span`: the lines are isolated text of their own (any script), and the only `span` inside the aria-hidden boxes is the typed one. */}
				{list.map((line, index) => (
					<bdi key={index} className={styles.phrase} data-text={line} />
				))}
			</span>
			<span className={styles.live} aria-hidden="true">
				{/* The key remounts the node when the lines change: the script owns its text, so React never has to update or remove it. */}
				<span key={key} ref={typedRef} className={styles.typed} data-text={first} />
				<span className={styles.caret} />
			</span>
		</span>
	);
}

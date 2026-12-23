import {glyphHash} from "./glyph-field";

/**
 * The text effects of the motion layer (00.md section 20.11): the decode of an index numeral or a short string
 * and the count-up of a stat numeral. The functions that make the text of a frame are pure (the same arguments give the same
 * text, no randomness: the hash of the position decides which character shows), a small shared ticker runs them.
 */

/**
 * The characters a LETTER shows before it settles. The ramp of the glyph field without the space: the decode of a word reads as the
 * same material as the field.
 */
export const SCRAMBLE_RAMP = ".:-=+*#%@";
/**
 * The characters a DIGIT shows before it settles: digits only. A large serif numeral in the ramp turns into ornaments (the asterisk
 * becomes a flower, `@:` stands where `01` will be); a digit that cycles through digits still reads as a number all the way.
 */
export const SCRAMBLE_DIGITS = "0123456789";

/** A letter or a digit is decoded; spaces, no-break spaces, punctuation and symbols stay where they are from the first frame. */
const decodable = (character: string) => /[\p{L}\p{N}]/u.test(character);
const isDigit = (character: string) => /\p{Nd}/u.test(character);

/**
 * The text of a decode at `progress` (0 to 1): the letters and digits settle from left to right (the first at about 10% of the
 * time, the last at 90%), the ones that have not settled yet show a character chosen by the hash of their position and of `tick`
 * (a digit cycles through {@link SCRAMBLE_DIGITS}, a letter through {@link SCRAMBLE_RAMP}), so a column of numbers does not
 * flicker in one rhythm. At 1 the result is `text` itself.
 */
export function scrambleText(text: string, progress: number, tick = 0, seed = 0): string {
	if (progress >= 1) return text;
	const characters = Array.from(text);
	const total = characters.filter(decodable).length;
	if (!total) return text;
	let index = 0;
	let out = "";
	for (const character of characters) {
		if (!decodable(character)) {
			out += character;
			continue;
		}
		const settle = 0.1 + (0.8 * (index + 1)) / total;
		if (progress >= settle) out += character;
		else {
			const pool = isDigit(character) ? SCRAMBLE_DIGITS : SCRAMBLE_RAMP;
			out += pool[Math.floor(glyphHash(index, tick, seed) * pool.length) % pool.length];
		}
		index++;
	}
	return out;
}

/** What a count-up needs from a printed number. */
export type CountParts = {
	/** The text as it is printed: what the count ends on. */
	final: string;
	/** Everything before the number (a sign, a currency sign). */
	prefix: string;
	/** Everything after it (a unit, a percent sign). */
	suffix: string;
	/** The number the count ends on. */
	value: number;
	/** The digits after the decimal separator, as printed. */
	decimals: number;
	/** The decimal separator as printed (`,` or `.`); empty without decimals. */
	decimalSeparator: string;
	/** The character that groups thousands as printed (a no-break space, a thin one, a plain one); empty when the number has no groups. */
	groupSeparator: string;
};

/** The first number of a text: groups of three digits joined by a space, or plain digits, then an optional fraction. */
const NUMBER = /(\d{1,3}(?:[   ]\d{3})+|\d+)(?:([.,])(\d+))?/;

/**
 * Reads the first number of a printed value so it can be counted up. `null` when there is no number, when it has a leading
 * zero (`"01"` is a step number, not an amount: it is decoded, not counted), or when it is too large to count exactly.
 */
export function parseCount(final: string): CountParts | null {
	const match = NUMBER.exec(final);
	if (!match) return null;
	const whole = match[1]!;
	const digits = whole.replace(/[   ]/g, "");
	if (digits.length > 1 && digits.startsWith("0")) return null;
	if (digits.length > 15) return null;
	const grouped = /[   ]/.exec(whole);
	const fraction = match[3] ?? "";
	const value = Number(fraction ? `${digits}.${fraction}` : digits);
	if (!Number.isFinite(value)) return null;
	return {
		final,
		prefix: final.slice(0, match.index),
		suffix: final.slice(match.index + match[0].length),
		value,
		decimals: fraction.length,
		decimalSeparator: match[2] ?? "",
		groupSeparator: grouped ? grouped[0] : "",
	};
}

/** The easing of the count: fast at the start, a soft landing. */
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * The text of a count-up at `progress` (0 to 1): the number grows from 0 to its value with the formatting of the final text kept
 * (the same group separator, the same decimal separator and digits, the same prefix and suffix). At 1 the result is `final`.
 */
export function countText(parts: CountParts, progress: number): string {
	if (progress >= 1) return parts.final;
	const current = parts.value * easeOut(Math.max(0, progress));
	const fixed = current.toFixed(parts.decimals);
	const [whole = "0", fraction = ""] = fixed.split(".");
	const grouped = parts.groupSeparator ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, parts.groupSeparator) : whole;
	return `${parts.prefix}${grouped}${parts.decimals ? `${parts.decimalSeparator}${fraction}` : ""}${parts.suffix}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The ticker
// ---------------------------------------------------------------------------------------------------------------------

/** Frames per second of a text run. A decode lasts under a second and a count a little over one, so 30 reads as smooth. */
const RUN_FPS = 30;

type Run = {
	frame: (progress: number, tick: number) => string;
	duration: number;
	write: (text: string) => void;
	done: () => void;
	start: number;
	last: number;
};
const runs = new Set<Run>();
let raf = 0;

function loop(now: number) {
	raf = 0;
	for (const run of Array.from(runs)) {
		if (!run.start) run.start = now;
		const progress = Math.min(1, (now - run.start) / run.duration);
		if (progress >= 1) {
			runs.delete(run);
			run.write(run.frame(1, 0));
			run.done();
		} else if (now - run.last >= 1000 / RUN_FPS) {
			run.last = now;
			run.write(run.frame(progress, Math.floor((now - run.start) / 70)));
		}
	}
	if (runs.size) raf = requestAnimationFrame(loop);
}

/**
 * Runs a text effect: `frame(progress, tick)` makes the text of a moment, `write` puts it on the page, `done` is called after the
 * last frame (progress 1, the final text). All runs of the page share one `requestAnimationFrame` loop that sleeps when none
 * is left. Returns the function that cancels this run without a last frame.
 */
export function runTextMotion(
	frame: Run["frame"],
	duration: number,
	write: Run["write"],
	done: Run["done"]
): () => void {
	const run: Run = {frame, duration: Math.max(1, duration), write, done, start: 0, last: 0};
	runs.add(run);
	write(frame(0, 0));
	if (!raf) raf = requestAnimationFrame(loop);
	return () => {
		runs.delete(run);
	};
}

/** Ends every run at once, each on its final text (the global pause and reduced motion use it). */
export function finishTextMotion() {
	for (const run of Array.from(runs)) {
		runs.delete(run);
		run.write(run.frame(1, 0));
		run.done();
	}
	if (raf) cancelAnimationFrame(raf);
	raf = 0;
}

import type {HTMLAttributes} from "react";
import {cn} from "../../utils";
import {atmosphereBase64Run} from "./base64";
import styles from "./code-strip.module.css";

export {atmosphereBase64, atmosphereBase64Run} from "./base64";

export type AtmosphereCodeStripProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
	/** What the strip says, in the voice of the page: the promise of the product, the offer. It is encoded unless `encode` is off. */
	text: string;
	/** How many copies of the encoded phrase make the line. Three are longer than any panel. Default 3. */
	repeat?: number;
	/** `false`: the line is `text` as it is (a string that is already code). Default `true`: the text is encoded to base64. */
	encode?: boolean;
	/** The edge of the host the strip stands along: `start` (the left one in LTR, default) or `end`. */
	side?: "start" | "end";
};

/**
 * A vertical line of tiny monospace base64 along an edge of a hero ("Окна" edition of 00): the encoded promise of the page, set sideways and
 * read from the top down. It is low in contrast, fades out at both ends and takes no pointer. It lies behind its host (`z-index: -1`; the
 * host is isolated while the strip is in it), so nothing stands on it.
 *
 * Decoration: hidden from readers of the screen, absent below 768 px where the edge belongs to the copy. It does not move on a loop; it only
 * comes in once, a fade, which the pause and reduced motion turn off. The 10 px size is the one exception to the 12 px floor of the system
 * (00.md 5.1): the string is `aria-hidden`, carries no information and is not meant to be read.
 */
export function AtmosphereCodeStrip({text, repeat = 3, encode = true, side = "start", className, ...props}: AtmosphereCodeStripProps) {
	const line = encode ? atmosphereBase64Run(text, repeat) : text.repeat(Math.max(1, Math.floor(repeat)));
	return (
		<div {...props} className={cn(styles.strip, className)} data-slot="code-strip" data-side={side} aria-hidden="true">
			<span className={styles.text}>{line}</span>
		</div>
	);
}

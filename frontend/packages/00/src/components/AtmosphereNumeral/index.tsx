import type {HTMLAttributes} from "react";
import {cn} from "../../utils";
import styles from "./numeral.module.css";

export type AtmosphereNumeralTone = "index" | "stat";

export type AtmosphereNumeralProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
	/** The figures as they are printed: `"01"`, `"3 480"`, `"98%"`, `"1,2 с"`. A string, so a leading zero stays. */
	value: string | number;
	/**
	 * `index`: the number of a step in a real sequence (Lora, muted); `stat`: a real number of the product
	 * (Geist 600, ink). Default `index`.
	 */
	tone?: AtmosphereNumeralTone;
	/**
	 * A numeral on the first screen stays as the server painted it (it is not decoded or counted again: that
	 * would be a reset of a number already read). `true` asks for the opposite: the figures are hidden from the first paint until
	 * the script runs, then count up (or decode) at once, so the visitor never sees the final value and then 0. Use it for the
	 * big number of a hero. Under reduced motion and on a paused page nothing is hidden; without script (or without the motion
	 * runtime, which `AtmosphereTheme` mounts) the figures appear after 3 s. Default false.
	 */
	playOnLoad?: boolean;
};

/**
 * A number set large (00.md section 20.9): the step number or the figure of a metric becomes the main
 * gesture of a cell, the caption beside it stays ordinary text. Lining and tabular figures. An `index` is Lora
 * 500 from 64 to 132 px, a `stat` is Geist 600 from 44 to 88 px.
 *
 * The element is an inline-block `<span>` read as text: the figures are content. In a list that already numbers its items
 * (`<ol>`) pass `aria-hidden="true"` so the number is not announced twice. The size can be changed with the `--numeral-size`
 * custom property on the element or its container (a narrow bento cell needs a smaller figure than a wide one).
 */
export function AtmosphereNumeral({value, tone = "index", playOnLoad = false, className, ...props}: AtmosphereNumeralProps) {
	return (
		<span
			{...props}
			data-slot="numeral"
			data-tone={tone}
			data-a00-play={playOnLoad ? "load" : undefined}
			className={cn(styles.root, className)}
		>
			{value}
		</span>
	);
}

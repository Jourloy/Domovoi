/*
 * No "use client": one plain <div> with a custom property, a Server Component can render it.
 */
import type {ComponentProps, CSSProperties} from "react";
import {cn} from "../../utils";
import styles from "./aspect-ratio.module.css";

export type AspectRatioProps = ComponentProps<"div"> & {
	/** Width divided by height: `16 / 9`, `1`, `3 / 4`. */
	ratio: number;
};

/**
 * A box of a fixed ratio. The ratio goes to the CSS custom property `--ratio`; `style` of the consumer is kept and
 * merged. A direct `<img>`, `<video>`, `<canvas>` or `<iframe>` child fills the box and covers it; any other child
 * is laid out as usual (position it with `absolute inset-0` to fill).
 */
function AspectRatio({ratio, className, style, ...props}: AspectRatioProps) {
	return (
		<div
			data-slot="aspect-ratio"
			style={{"--ratio": ratio, ...style} as CSSProperties}
			className={cn(styles.root, className)}
			{...props}
		/>
	);
}

export {AspectRatio};

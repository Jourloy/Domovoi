import type {CSSProperties, HTMLAttributes} from "react";
import {cn} from "../../utils";
import styles from "./marks.module.css";

export type AtmosphereMarksProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
	/** `corners`: four L brackets with 12 px arms; `cross`: four registration crosses of 11 px. */
	variant?: "corners" | "cross";
	/** Distance in px from the edges of the relative parent. Default 12 (corners) and 16 (cross). */
	inset?: number;
};

/**
 * Crop and registration marks (00.md section 20): decorative corner marks laid over the edges of the
 * nearest positioned ancestor, never over its content. `aria-hidden`, `pointer-events: none`.
 */
export function AtmosphereMarks({variant = "corners", inset, className, style, ...props}: AtmosphereMarksProps) {
	const inline: CSSProperties & {"--marks-inset"?: string} = {...style};
	if (inset !== undefined && Number.isFinite(inset)) inline["--marks-inset"] = `${Math.max(0, inset)}px`;
	return (
		<span
			{...props}
			aria-hidden="true"
			data-variant={variant}
			data-slot="marks"
			className={cn(styles.root, className)}
			style={inline}
		>
			<i className={styles.mark} />
			<i className={styles.mark} />
			<i className={styles.mark} />
			<i className={styles.mark} />
		</span>
	);
}

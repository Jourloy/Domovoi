import type {HTMLAttributes} from "react";
import {AtmosphereReveal} from "../AtmosphereReveal";
import type {AtmosphereStyle} from "../AtmosphereTheme";
import {cn} from "../../utils";
import styles from "./atmosphere-highlight.module.css";

export type AtmosphereHighlightProps = HTMLAttributes<HTMLSpanElement> & {
	variant?: "selection" | "marker" | "underline";
	handles?: boolean;
	motion?: boolean;
	delay?: number;
};
export function AtmosphereHighlight({
	variant = "selection",
	handles = true,
	motion = false,
	delay = 0,
	className,
	children,
	...props
}: AtmosphereHighlightProps) {
	return (
		<AtmosphereReveal
			as="span"
			effect="none"
			disabled={!motion}
			className={styles.motion}
			style={{"--a00-highlight-delay": `${Math.max(0, delay)}ms`} as AtmosphereStyle}
		>
			<span
				{...props}
				className={cn(
					styles.root,
					styles[variant],
					handles && variant === "selection" && styles.handles,
					className
				)}
			>
				{children}
			</span>
		</AtmosphereReveal>
	);
}

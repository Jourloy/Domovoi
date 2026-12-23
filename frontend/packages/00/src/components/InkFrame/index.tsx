import {createElement, useId, type ElementType, type ReactNode} from "react";
import {cn} from "../../utils";
import styles from "./ink-frame.module.css";

export type InkFrameProps = {
	variant?: "plain" | "hairline" | "hard" | "rule-left" | "offset" | "rough" | "torn";
	tone?: "paper" | "paper-light" | "ink";
	pad?: 16 | 24 | 32 | 48;
	tilt?: boolean;
	as?: ElementType;
	className?: string;
	bodyClassName?: string;
	children?: ReactNode;
};

export function InkFrame({
	variant = "plain",
	tone = "paper",
	pad = 24,
	tilt = false,
	as: Component = "div",
	className,
	bodyClassName,
	children,
}: InkFrameProps) {
	const roughFilterId = `ink-frame-rough-${useId().replaceAll(":", "")}`;
	const variantClassName =
		variant === "rule-left"
			? styles.variantRuleLeft
			: variant === "plain"
				? styles.variantPlain
				: variant === "hairline"
					? styles.variantHairline
					: variant === "hard"
						? styles.variantHard
						: variant === "offset"
							? styles.variantOffset
							: variant === "rough"
								? styles.variantRough
								: styles.variantTorn;
	const toneClassName =
		tone === "paper-light" ? styles.tonePaperLight : tone === "ink" ? styles.toneInk : styles.tonePaper;

	const frame = createElement(
		Component,
		{
			className: cn(
				styles.root,
				variantClassName,
				toneClassName,
				styles[`pad${pad}`],
				tilt && styles.tilt,
				className
			),
			"data-variant": variant,
			"data-tone": tone,
		},
		<>
			{variant === "rough" ? (
				<svg className={styles.roughBorder} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden={true} pointerEvents="none">
					<defs>
						<filter id={roughFilterId} x="-5%" y="-5%" width="110%" height="110%">
							<feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7" result="noise" />
							<feDisplacementMap in="SourceGraphic" in2="noise" scale="1.5" />
						</filter>
					</defs>
					<rect x="0.5" y="0.5" width="99" height="99" fill="none" stroke="currentColor" strokeWidth="0.8" vectorEffect="non-scaling-stroke" filter={`url(#${roughFilterId})`} />
				</svg>
			) : null}
			<div className={cn(styles.body, bodyClassName)}>{children}</div>
		</>
	);

	return frame;
}

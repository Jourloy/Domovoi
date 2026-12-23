import type {ReactNode} from "react";
import {cn} from "../../utils";
import styles from "./ink-rule.module.css";

export type InkRuleProps = {
	weight?: "hair" | "ink" | "heavy";
	label?: ReactNode;
	labelAlign?: "left" | "right";
	as?: "hr" | "div";
	tone?: "ink" | "paper";
	className?: string;
	"aria-hidden"?: boolean | "true" | "false";
};

export function InkRule({
	weight = "hair",
	label,
	labelAlign = "left",
	as = "hr",
	tone = "ink",
	className,
	"aria-hidden": ariaHidden,
}: InkRuleProps) {
	const classes = cn(
		styles.root,
		weight === "hair" ? styles.weightHair : weight === "ink" ? styles.weightInk : styles.weightHeavy,
		tone === "paper" ? styles.tonePaper : styles.toneInk,
		labelAlign === "right" ? styles.labelRight : styles.labelLeft,
		className
	);

	if (as === "hr" && label === undefined) {
		return <hr className={classes} aria-hidden={ariaHidden} />;
	}

	return (
		<div className={classes} role="separator" aria-hidden={ariaHidden}>
			<span className={styles.line} aria-hidden={true} />
			{label !== undefined ? <span className={styles.label}>{label}</span> : null}
		</div>
	);
}

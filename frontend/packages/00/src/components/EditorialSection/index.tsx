import {createElement, type ElementType, type ReactNode} from "react";
import {cn} from "../../utils";
import {EditorialShell} from "../EditorialShell";
import styles from "./editorial-section.module.css";

export type EditorialSectionPad = 96 | 120 | 128 | 160 | 200;
export type EditorialSectionTone = "paper" | "paper-light" | "ink";
export type EditorialSectionRule = "none" | "top" | "bottom" | "both";

export type EditorialSectionProps = {
	pad?: EditorialSectionPad;
	tone?: EditorialSectionTone;
	rule?: EditorialSectionRule;
	number?: string;
	numberAlign?: "left" | "right";
	shell?: boolean;
	shellClassName?: string;
	id?: string;
	className?: string;
	"aria-labelledby"?: string;
	as?: ElementType;
	children?: ReactNode;
};

export function EditorialSection({
	pad = 96,
	tone = "paper",
	rule = "none",
	number,
	numberAlign = "left",
	shell = true,
	shellClassName,
	id,
	className,
	"aria-labelledby": ariaLabelledBy,
	as: Component = "section",
	children,
}: EditorialSectionProps) {
	const ruleClassName =
		rule === "top"
			? styles.ruleTop
			: rule === "bottom"
				? styles.ruleBottom
				: rule === "both"
					? styles.ruleBoth
					: styles.ruleNone;
	const toneClassName =
		tone === "paper-light" ? styles.tonePaperLight : tone === "ink" ? styles.toneInk : styles.tonePaper;

	const content = shell ? <EditorialShell className={cn(styles.shell, shellClassName)}>{children}</EditorialShell> : children;

	return createElement(
		Component,
		{
			className: cn(styles.root, toneClassName, ruleClassName, className),
			id,
			"aria-labelledby": ariaLabelledBy,
			"data-pad": pad,
			"data-number-align": numberAlign,
		},
		<>
			{number ? (
				<span className={styles.number} aria-hidden={true}>
					{number}
				</span>
			) : null}
			{content}
		</>
	);
}

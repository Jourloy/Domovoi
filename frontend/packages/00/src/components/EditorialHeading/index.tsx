import {createElement, type ElementType, type ReactNode} from "react";
import {cn} from "../../utils";
import styles from "./editorial-heading.module.css";

export type EditorialHeadingProps = {
	level: 1 | 2 | 3;
	size?: "display" | "h1" | "h2" | "h3" | "statement";
	balance?: boolean;
	align?: "left" | "center" | "right";
	tone?: "ink" | "paper";
	className?: string;
	id?: string;
	children?: ReactNode;
};

export function EditorialHeading({
	level,
	size,
	balance = true,
	align = "left",
	tone = "ink",
	className,
	id,
	children,
}: EditorialHeadingProps) {
	const resolvedSize = size ?? (level === 1 ? "h1" : level === 2 ? "h2" : "h3");
	const HeadingTag = `h${level}` as ElementType;
	const sizeClassName =
		resolvedSize === "display"
			? styles.sizeDisplay
			: resolvedSize === "h1"
				? styles.sizeH1
				: resolvedSize === "h2"
					? styles.sizeH2
					: resolvedSize === "h3"
						? styles.sizeH3
						: styles.sizeStatement;
	const alignClassName =
		align === "center" ? styles.alignCenter : align === "right" ? styles.alignRight : styles.alignLeft;

	return createElement(
		HeadingTag,
		{
			className: cn(styles.root, sizeClassName, alignClassName, tone === "paper" ? styles.tonePaper : styles.toneInk, className),
			id,
			"data-balance": balance ? "true" : "false",
		},
		children
	);
}

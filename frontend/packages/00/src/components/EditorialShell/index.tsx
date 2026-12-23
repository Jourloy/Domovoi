import {createElement, type CSSProperties, type ElementType, type ReactNode} from "react";
import {cn} from "../../utils";
import styles from "./editorial-shell.module.css";

export type EditorialShellProps = {
	as?: ElementType;
	grid?: boolean;
	className?: string;
	children?: ReactNode;
	style?: CSSProperties;
};

export function EditorialShell({
	as: Component = "div",
	grid = true,
	className,
	children,
	style,
}: EditorialShellProps) {
	return createElement(
		Component,
		{
			className: cn(styles.root, grid ? styles.grid : styles.plain, className),
			style,
		},
		children
	);
}

export type EditorialColumnProps = {
	start?: number;
	span?: number;
	mobileSpan?: number;
	as?: ElementType;
	className?: string;
	children?: ReactNode;
};

export function EditorialColumn({
	start = 1,
	span = 12,
	mobileSpan,
	as: Component = "div",
	className,
	children,
}: EditorialColumnProps) {
	const style: CSSProperties & Record<"--ed-column-start" | "--ed-column-span" | "--ed-mobile-span", number> = {
		"--ed-column-start": start,
		"--ed-column-span": span,
		"--ed-mobile-span": mobileSpan ?? span,
	};

	return createElement(
		Component,
		{
			className: cn(styles.column, className),
			style,
			"data-mobile-span": mobileSpan === undefined ? undefined : mobileSpan,
		},
		children
	);
}

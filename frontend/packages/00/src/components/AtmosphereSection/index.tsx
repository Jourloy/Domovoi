import {createElement, type HTMLAttributes} from "react";
import {cn} from "../../utils";
import styles from "./atmosphere-section.module.css";

export type AtmosphereShellProps = HTMLAttributes<HTMLDivElement>;
export function AtmosphereShell({className, ...props}: AtmosphereShellProps) {
	return <div {...props} className={cn(styles.shell, className)} />;
}

export type AtmosphereSectionProps = HTMLAttributes<HTMLElement> & {
	expression?: "quiet" | "editorial" | "expressive";
	tone?: "ivory" | "surface" | "rose";
	/** Opt-in local grid behind the content (48 px cells, radial mask). Default: off. */
	grid?: boolean;
	shellClassName?: string;
};
export function AtmosphereSection({
	expression = "quiet",
	tone = "ivory",
	grid = false,
	shellClassName,
	className,
	children,
	...props
}: AtmosphereSectionProps) {
	return (
		<section
			{...props}
			data-expression={expression}
			data-tone={tone}
			className={cn(styles.section, grid && styles.grid, className)}
		>
			<AtmosphereShell className={shellClassName}>{children}</AtmosphereShell>
		</section>
	);
}

export type AtmosphereHeadingProps = HTMLAttributes<HTMLHeadingElement> & {
	as?: "h1" | "h2" | "h3";
	size?: "section" | "display" | "card";
};
export function AtmosphereHeading({
	as = "h2",
	size = "section",
	className,
	...props
}: AtmosphereHeadingProps) {
	return createElement(as, {
		...props,
		className: cn(
			styles.heading,
			size === "section" ? styles.sectionHeading : styles[size],
			className
		),
	});
}

import {createElement, type HTMLAttributes, type ReactNode} from "react";
import {holoFoilClass} from "../../holo-foil";
import {cn} from "../../utils";
import styles from "./atmosphere-card.module.css";

export type AtmosphereCardProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
	as?: "article" | "div" | "li";
	/**
	 * `paper` is the outlined anatomy with a light border and a hard shadow (`--a00-shadow-hard-sm`). Under
	 * `data-a00-card-material="paper"` (html or AtmosphereTheme `cardMaterial`) every `outlined`
	 * card renders as paper. `holo` is the holographic foil of 00.md 20.10 (one main card per screen), drawn as a light iridescent foil.
	 */
	tone?: "outlined" | "paper" | "raised" | "glass" | "accent" | "open" | "holo";
	pose?: "flat" | "left" | "center" | "right";
	title?: ReactNode;
	/** Meaningful context or metadata above the title. */
	metadata?: ReactNode;
	/**
	 * @deprecated The title follows its level (`headingAs`), not the weight of the card (00.md 5.3): `feature` keeps the layout of
	 * the header (the icon at the end of the line) and no longer enlarges the title.
	 */
	titleSize?: "default" | "feature";
	/** The level of the title in the document and its look: `h2` is H2, `h3` (default) and `h4` are H3 (00.md 5.3). */
	headingAs?: "h2" | "h3" | "h4";
	/** Supporting metadata, rendered below the heading. */
	caption?: ReactNode;
	icon?: ReactNode;
	footer?: ReactNode;
	classNames?: Partial<
		Record<"metadata" | "header" | "icon" | "caption" | "title" | "body" | "footer", string>
	>;
};
export function AtmosphereCard({
	as = "article",
	tone = "outlined",
	pose = "flat",
	title,
	metadata,
	titleSize = "default",
	headingAs = "h3",
	caption,
	icon,
	footer,
	classNames = {},
	className,
	children,
	...props
}: AtmosphereCardProps) {
	return createElement(
		as,
		{
			...props,
			className: cn(
				styles.root,
				styles[tone],
				tone === "holo" && holoFoilClass,
				titleSize === "feature" && styles.feature,
				className
			),
			"data-slot": "atmosphere-card",
			"data-tone": tone,
			"data-pose": pose,
		},
		<>
			{metadata != null ? (
				<div className={cn(styles.metadata, classNames.metadata)}>{metadata}</div>
			) : null}
			{icon != null || caption != null || title != null ? (
				<header className={cn(styles.header, classNames.header)}>
					{icon != null ? (
						<div className={cn(styles.icon, classNames.icon)} aria-hidden="true">
							{icon}
						</div>
					) : null}
					<div className={styles.headingGroup}>
						{title != null
							? createElement(
									headingAs,
									{className: cn(styles.title, classNames.title)},
									title
								)
							: null}
						{caption != null ? (
							<p className={cn(styles.caption, classNames.caption)}>{caption}</p>
						) : null}
					</div>
				</header>
			) : null}
			{children != null ? (
				<div className={cn(styles.body, classNames.body)}>{children}</div>
			) : null}
			{footer != null ? (
				<footer className={cn(styles.footer, classNames.footer)}>{footer}</footer>
			) : null}
		</>
	);
}

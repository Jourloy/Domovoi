/*
 * No "use client": seven plain `<div>`s with classes (the title also takes `render`, which only runs hooks in the browser).
 * A Server Component renders the whole card.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {holoFoilClass} from "../../holo-foil";
import {cn} from "../../utils";
import styles from "./card.module.css";

export type CardSize = "default" | "sm";
/** `holo` is the holographic foil of 00.md section 20.10: a light iridescent card. */
export type CardTone = "default" | "holo";

export type CardProps = ComponentProps<"div"> & {
	/** `sm` takes the smaller inset (`--card-spacing`). */
	size?: CardSize;
	/** `default` is the product material; `holo` is one main card per screen in foil. Default `default`. */
	tone?: CardTone;
};
export type CardHeaderProps = ComponentProps<"div">;
export type CardTitleProps = useRender.ComponentProps<"div">;
export type CardDescriptionProps = ComponentProps<"div">;
export type CardActionProps = ComponentProps<"div">;
export type CardContentProps = ComponentProps<"div">;
export type CardFooterProps = ComponentProps<"div">;

/**
 * The outlined card of 00 (00.md section 7.1, 10.2): `--a00-surface`, a 1px `--a00-ink` border, radius
 * `--a00-radius-card`, no shadow. The sections take their inset from `--card-spacing` (28px, 24px up to 1000px wide),
 * so a section can reach the edge with `margin-inline: calc(var(--card-spacing) * -1)`. The material follows the product
 * choice: `data-a00-card-material="paper"` on an ancestor (`AtmosphereTheme cardMaterial="paper"`) turns it into paper.
 */
function Card({className, size = "default", tone = "default", ...props}: CardProps) {
	return (
		<div
			data-slot="card"
			data-size={size}
			data-tone={tone === "holo" ? "holo" : undefined}
			className={cn(styles.root, tone === "holo" && holoFoilClass, className)}
			{...props}
		/>
	);
}

/** Title, description and an optional action. The action takes the second column and both rows. */
function CardHeader({className, ...props}: CardHeaderProps) {
	return <div data-slot="card-header" className={cn(styles.header, className)} {...props} />;
}

/**
 * The title is a heading and its level decides the look (00.md 5.3). It renders a `<div>` that looks like H3 (Lora 24 / 500).
 * For another level give it the element, `render={<h2 />}`, or the ARIA level of a div, `role="heading" aria-level={2}`: that is
 * H2 (Lora 28 to 32 / 600). A card title is never H1.
 */
function CardTitle({className, render, ...props}: CardTitleProps) {
	return useRender({
		defaultTagName: "div",
		props: {...props, className: cn(styles.title, className)},
		render,
		state: {slot: "card-title"},
	});
}

function CardDescription({className, ...props}: CardDescriptionProps) {
	return <div data-slot="card-description" className={cn(styles.description, className)} {...props} />;
}

/** A button, a link or a badge at the end of the header row. */
function CardAction({className, ...props}: CardActionProps) {
	return <div data-slot="card-action" className={cn(styles.action, className)} {...props} />;
}

function CardContent({className, ...props}: CardContentProps) {
	return <div data-slot="card-content" className={cn(styles.content, className)} {...props} />;
}

function CardFooter({className, ...props}: CardFooterProps) {
	return <div data-slot="card-footer" className={cn(styles.footer, className)} {...props} />;
}

export {Card, CardHeader, CardFooter, CardTitle, CardAction, CardDescription, CardContent};

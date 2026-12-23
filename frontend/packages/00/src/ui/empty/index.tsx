/*
 * No "use client": six plain `<div>`s with classes (the title also takes `render`, which only runs hooks in the browser), so a
 * Server Component renders the whole state.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {cn} from "../../utils";
import styles from "./empty.module.css";

export type EmptyMediaVariant = "default" | "icon";

/** Same shape as shadcn's `VariantProps<typeof emptyMediaVariants>`: `null` means the default. */
export type EmptyMediaVariantProps = {
	variant?: EmptyMediaVariant | null;
};

export type EmptyProps = ComponentProps<"div">;
export type EmptyHeaderProps = ComponentProps<"div">;
export type EmptyMediaProps = ComponentProps<"div"> & EmptyMediaVariantProps;
export type EmptyTitleProps = useRender.ComponentProps<"div">;
export type EmptyDescriptionProps = ComponentProps<"div">;
export type EmptyContentProps = ComponentProps<"div">;

const mediaVariantClass: Record<EmptyMediaVariant, string | undefined> = {
	default: undefined,
	icon: styles.mediaIcon,
};

/**
 * An empty state: what is missing and what to do next. Add `className="border border-dashed"` (Tailwind) or your own
 * border for an outline: the border color and the dashed style are already set, the width is zero by default.
 */
function Empty({className, ...props}: EmptyProps) {
	return <div data-slot="empty" className={cn(styles.root, className)} {...props} />;
}

/** Wraps the media, the title and the description. */
function EmptyHeader({className, ...props}: EmptyHeaderProps) {
	return <div data-slot="empty-header" className={cn(styles.header, className)} {...props} />;
}

/**
 * The picture of the state: an icon in a square (`variant="icon"`) or anything else (an avatar, a pixel icon of `AtmosphereIcon`). The
 * `data-slot` is `empty-icon`, as in shadcn.
 */
function EmptyMedia({className, variant, ...props}: EmptyMediaProps) {
	const resolved = variant ?? "default";
	return (
		<div
			data-slot="empty-icon"
			data-variant={resolved}
			className={cn(styles.media, mediaVariantClass[resolved], className)}
			{...props}
		/>
	);
}

/**
 * The title is a heading and its level decides the look (00.md 5.3): a `<div>` that looks like H3 (Lora 24 / 500). A state that
 * fills a page of its own is H2: `render={<h2 />}` or `role="heading" aria-level={2}` (Lora 28 to 32 / 600).
 */
function EmptyTitle({className, render, ...props}: EmptyTitleProps) {
	return useRender({
		defaultTagName: "div",
		props: {...props, className: cn(styles.title, className)},
		render,
		state: {slot: "empty-title"},
	});
}

function EmptyDescription({className, ...props}: EmptyDescriptionProps) {
	return <div data-slot="empty-description" className={cn(styles.description, className)} {...props} />;
}

/** The first step: buttons, a field, a link. */
function EmptyContent({className, ...props}: EmptyContentProps) {
	return <div data-slot="empty-content" className={cn(styles.content, className)} {...props} />;
}

export {Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyContent, EmptyMedia};

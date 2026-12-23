/*
 * No "use client": `useRender` only runs hooks in the browser (it checks `document`), so a Server Component can render
 * an item, `render={<Link />}` included. The other parts are plain markup. `itemVariants` lives in `variants.ts`.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {cn} from "../../utils";
import {mergeClassName} from "../_internal";
import {Separator, type SeparatorProps} from "../separator";
import styles from "./item.module.css";
import {itemMediaVariants, itemVariants, type ItemMediaVariantProps, type ItemVariantProps} from "./variants";

export type ItemProps = useRender.ComponentProps<"div"> & ItemVariantProps;
export type ItemGroupProps = ComponentProps<"div">;
export type ItemSeparatorProps = SeparatorProps;
export type ItemMediaProps = ComponentProps<"div"> & ItemMediaVariantProps;
export type ItemContentProps = ComponentProps<"div">;
export type ItemTitleProps = ComponentProps<"div">;
export type ItemDescriptionProps = ComponentProps<"p">;
export type ItemActionsProps = ComponentProps<"div">;
export type ItemHeaderProps = ComponentProps<"div">;
export type ItemFooterProps = ComponentProps<"div">;

/**
 * A row with media, a title, a description and actions. A `<div>` by default; `render` turns it into a link
 * (`<Item render={<a href="/docs" />}>`): hover and focus then belong to the anchor.
 */
function Item({className, variant, size, render, ...props}: ItemProps) {
	const resolvedVariant = variant ?? "default";
	const resolvedSize = size ?? "default";
	return useRender({
		defaultTagName: "div",
		props: {...props, className: itemVariants({variant: resolvedVariant, size: resolvedSize, className})},
		render,
		state: {slot: "item", variant: resolvedVariant, size: resolvedSize},
	});
}

/**
 * A list of items. It carries `role="list"`, so give every `Item` inside it `role="listitem"` (the items are not
 * list items by themselves, they can also be used alone).
 */
function ItemGroup({className, ...props}: ItemGroupProps) {
	return <div role="list" data-slot="item-group" className={cn(styles.group, className)} {...props} />;
}

function ItemSeparator({className, ...props}: ItemSeparatorProps) {
	return (
		<Separator
			data-slot="item-separator"
			orientation="horizontal"
			className={mergeClassName(styles.separator, className)}
			{...props}
		/>
	);
}

/** An icon, an image or an avatar at the start of the row. `variant`: `default` (as is), `icon` (a plate), `image`. */
function ItemMedia({className, variant, ...props}: ItemMediaProps) {
	const resolved = variant ?? "default";
	return (
		<div
			data-slot="item-media"
			data-variant={resolved}
			className={itemMediaVariants({variant: resolved, className})}
			{...props}
		/>
	);
}

/** The column with the title and the description. It takes the free width of the row. */
function ItemContent({className, ...props}: ItemContentProps) {
	return <div data-slot="item-content" className={cn(styles.content, className)} {...props} />;
}

function ItemTitle({className, ...props}: ItemTitleProps) {
	return <div data-slot="item-title" className={cn(styles.title, className)} {...props} />;
}

function ItemDescription({className, ...props}: ItemDescriptionProps) {
	return <p data-slot="item-description" className={cn(styles.description, className)} {...props} />;
}

/** Buttons, a badge or an icon at the end of the row. */
function ItemActions({className, ...props}: ItemActionsProps) {
	return <div data-slot="item-actions" className={cn(styles.actions, className)} {...props} />;
}

/** A full-width row above the content (an image, a label). */
function ItemHeader({className, ...props}: ItemHeaderProps) {
	return <div data-slot="item-header" className={cn(styles.header, className)} {...props} />;
}

/** A full-width row below the content. */
function ItemFooter({className, ...props}: ItemFooterProps) {
	return <div data-slot="item-footer" className={cn(styles.footer, className)} {...props} />;
}

export {
	Item,
	ItemMedia,
	ItemContent,
	ItemActions,
	ItemGroup,
	ItemSeparator,
	ItemTitle,
	ItemDescription,
	ItemHeader,
	ItemFooter,
};

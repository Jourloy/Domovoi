/*
 * No "use client": `BubbleContent` uses `useRender`, which only runs hooks in the browser (it checks `document`), so a
 * Server Component can render a bubble, `render={<button />}` included. The other parts are plain markup.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {cn} from "../../utils";
import styles from "./bubble.module.css";
import {bubbleVariants, type BubbleVariantProps} from "./variants";

export type BubbleAlign = "start" | "end";
export type BubbleReactionsSide = "top" | "bottom";

export type BubbleGroupProps = ComponentProps<"div">;
export type BubbleProps = ComponentProps<"div"> &
	BubbleVariantProps & {
		/** Which edge of the conversation the bubble sticks to. In a `Message` with `align="end"` it follows the message. */
		align?: BubbleAlign;
	};
export type BubbleContentProps = useRender.ComponentProps<"div">;
export type BubbleReactionsProps = ComponentProps<"div"> & {
	/** The edge of the bubble the row hangs on. Default `bottom`. */
	side?: BubbleReactionsSide;
	/** The inline end the row is anchored to. Default `end`. */
	align?: BubbleAlign;
};

/** Consecutive bubbles of one sender. Put `align` on every `Bubble`, not on the group. */
function BubbleGroup({className, ...props}: BubbleGroupProps) {
	return <div data-slot="bubble-group" className={cn(styles.group, className)} {...props} />;
}

/** The frame of one reply: a surface (`BubbleContent`) and, optionally, reactions on its edge. Max 80% of the row. */
function Bubble({variant, align = "start", className, ...props}: BubbleProps) {
	const resolved = variant ?? "default";
	return (
		<div
			data-slot="bubble"
			data-variant={resolved}
			data-align={align}
			className={bubbleVariants({variant: resolved, className})}
			{...props}
		/>
	);
}

/**
 * The surface with the text. A `<div>` by default; `render={<button />}` or `render={<a href="/help" />}` makes the whole
 * bubble a control (a quick reply, a link): it gets a focus ring, a 44 px height and lifts 2 px under a mouse.
 */
function BubbleContent({className, render, ...props}: BubbleContentProps) {
	return useRender({
		defaultTagName: "div",
		props: {...props, className: cn(styles.content, className)},
		render,
		state: {slot: "bubble-content"},
	});
}

/** A row of reactions or quick actions that overlaps the edge of the bubble. Leave vertical space for the overlap. */
function BubbleReactions({side = "bottom", align = "end", className, ...props}: BubbleReactionsProps) {
	return (
		<div
			data-slot="bubble-reactions"
			data-align={align}
			data-side={side}
			className={cn(styles.reactions, className)}
			{...props}
		/>
	);
}

export {BubbleGroup, Bubble, BubbleContent, BubbleReactions};

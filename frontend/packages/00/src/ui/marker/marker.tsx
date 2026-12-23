/*
 * No "use client": `useRender` only runs hooks in the browser (it checks `document`), so a Server Component can render
 * a marker, `render={<a />}` included. The other parts are plain markup. `markerVariants` lives in `variants.ts`.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {cn} from "../../utils";
import styles from "./marker.module.css";
import {markerVariants, type MarkerVariantProps} from "./variants";

export type MarkerProps = useRender.ComponentProps<"div"> & MarkerVariantProps;
export type MarkerIconProps = ComponentProps<"span">;
export type MarkerContentProps = ComponentProps<"span"> & {
	/**
	 * Extension of shadcn, which asks for the `shimmer` utility class of its own Tailwind preset. A slow light pass over
	 * the text for a streaming status ("Думаю"). It stops under reduced motion.
	 */
	shimmer?: boolean;
};

/**
 * An inline note of a conversation: a status, a system line, a row with a rule or a labelled divider. A `<div>` by default;
 * `render` turns it into a link or a button (`<Marker render={<a href="/files" />}>`). Streaming markers carry
 * `role="status"` so the update is announced.
 */
function Marker({className, variant, render, ...props}: MarkerProps) {
	const resolved = variant ?? "default";
	return useRender({
		defaultTagName: "div",
		props: {...props, className: markerVariants({variant: resolved, className})},
		render,
		state: {slot: "marker", variant: resolved},
	});
}

/** A decorative 16 px icon slot, hidden from assistive technology: the neighbouring `MarkerContent` carries the meaning. */
function MarkerIcon({className, ...props}: MarkerIconProps) {
	return <span data-slot="marker-icon" aria-hidden="true" className={cn(styles.icon, className)} {...props} />;
}

function MarkerContent({className, shimmer = false, ...props}: MarkerContentProps) {
	return (
		<span
			data-slot="marker-content"
			data-shimmer={shimmer ? "" : undefined}
			className={cn(styles.content, className)}
			{...props}
		/>
	);
}

export {Marker, MarkerIcon, MarkerContent};

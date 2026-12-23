/*
 * No "use client": thin wrappers over the Base UI parts (client components themselves), no hooks of our own, so the
 * scroll area stays importable from Server Components.
 */
import {ScrollArea as ScrollAreaPrimitive} from "@base-ui/react/scroll-area";
import {mergeClassName} from "../_internal";
import styles from "./scroll-area.module.css";

export type ScrollAreaProps = ScrollAreaPrimitive.Root.Props & {
	/**
	 * Props of the scrolling viewport (an extension of 00, not in shadcn): the viewport is what takes the keyboard focus,
	 * so a name for it goes here, `viewportProps={{role: "region", "aria-label": "Список версий"}}`. `className` is added
	 * to the class of the viewport.
	 */
	viewportProps?: ScrollAreaPrimitive.Viewport.Props;
};
export type ScrollBarProps = ScrollAreaPrimitive.Scrollbar.Props;

/**
 * A native scroll container with a thin custom scrollbar. Give the area a size (`height`, `max-height`, `width`):
 * the viewport fills it. The vertical scrollbar and the corner are drawn by the component; a horizontal one is added
 * as a child, `<ScrollBar orientation="horizontal" />`, as in shadcn. The viewport takes keyboard focus when it
 * scrolls, so the arrows, Page Up/Down, Home and End work.
 */
function ScrollArea({className, children, viewportProps, ...props}: ScrollAreaProps) {
	return (
		<ScrollAreaPrimitive.Root
			data-slot="scroll-area"
			className={mergeClassName(styles.root, className)}
			{...props}
		>
			<ScrollAreaPrimitive.Viewport
				data-slot="scroll-area-viewport"
				{...viewportProps}
				className={mergeClassName(styles.viewport, viewportProps?.className)}
			>
				{children}
			</ScrollAreaPrimitive.Viewport>
			<ScrollBar />
			<ScrollAreaPrimitive.Corner />
		</ScrollAreaPrimitive.Root>
	);
}

/** A track with a thumb. It is hidden while the content fits. `orientation` is `vertical` by default. */
function ScrollBar({className, orientation = "vertical", ...props}: ScrollBarProps) {
	return (
		<ScrollAreaPrimitive.Scrollbar
			data-slot="scroll-area-scrollbar"
			data-orientation={orientation}
			orientation={orientation}
			className={mergeClassName(styles.scrollbar, className)}
			{...props}
		>
			<ScrollAreaPrimitive.Thumb data-slot="scroll-area-thumb" className={styles.thumb} />
		</ScrollAreaPrimitive.Scrollbar>
	);
}

export {ScrollArea, ScrollBar};

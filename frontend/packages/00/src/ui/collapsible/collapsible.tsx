/*
 * No "use client": thin wrappers over the Base UI parts (client components themselves), no hooks of our own, so the
 * collapsible stays importable from Server Components.
 */
import {Collapsible as CollapsiblePrimitive} from "@base-ui/react/collapsible";
import {mergeClassName} from "../_internal";
import styles from "./collapsible.module.css";

export type CollapsibleProps = CollapsiblePrimitive.Root.Props;
export type CollapsibleTriggerProps = CollapsiblePrimitive.Trigger.Props;
export type CollapsibleContentProps = CollapsiblePrimitive.Panel.Props;

/** A panel that opens and closes. `defaultOpen` starts it open; `open` and `onOpenChange` control it. */
function Collapsible({className, ...props}: CollapsibleProps) {
	return <CollapsiblePrimitive.Root data-slot="collapsible" className={className} {...props} />;
}

/**
 * A `<button>` with a plain text look. Compose it with a ready button through `render`:
 * `<CollapsibleTrigger render={<Button variant="ghost" />}>`; the look of that button wins over the plain one.
 */
function CollapsibleTrigger({className, ...props}: CollapsibleTriggerProps) {
	return (
		<CollapsiblePrimitive.Trigger
			data-slot="collapsible-trigger"
			className={mergeClassName(styles.trigger, className)}
			{...props}
		/>
	);
}

/**
 * The panel. Its height follows `--collapsible-panel-height` and the panel clips what overflows it, so padding,
 * borders and margins belong on a child, not on the panel: they would not collapse with the height.
 */
function CollapsibleContent({className, ...props}: CollapsibleContentProps) {
	return (
		<CollapsiblePrimitive.Panel
			data-slot="collapsible-content"
			className={mergeClassName(styles.content, className)}
			{...props}
		/>
	);
}

export {Collapsible, CollapsibleTrigger, CollapsibleContent};

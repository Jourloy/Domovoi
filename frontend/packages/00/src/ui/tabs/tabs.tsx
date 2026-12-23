/*
 * No "use client": every part is a thin wrapper over a Base UI part (those are client components themselves) and the
 * wrappers use no hooks, so the whole family stays importable from Server Components.
 */
import {Tabs as TabsPrimitive} from "@base-ui/react/tabs";
import {mergeClassName} from "../_internal";
import {tabsListVariants, type TabsListVariantProps} from "./variants";
import styles from "./tabs.module.css";

export type TabsProps = TabsPrimitive.Root.Props;
export type TabsListProps = TabsPrimitive.List.Props & TabsListVariantProps;
export type TabsTriggerProps = TabsPrimitive.Tab.Props;
export type TabsContentProps = TabsPrimitive.Panel.Props;

/** Groups the tab list and the panels. `orientation` also reaches Base UI, so arrow keys follow the layout. */
function Tabs({className, orientation = "horizontal", ...props}: TabsProps) {
	return (
		<TabsPrimitive.Root
			data-slot="tabs"
			orientation={orientation}
			className={mergeClassName(styles.root, className)}
			{...props}
		/>
	);
}

function TabsList({className, variant = "default", ...props}: TabsListProps) {
	return (
		<TabsPrimitive.List
			data-slot="tabs-list"
			data-variant={variant ?? "default"}
			className={mergeClassName(tabsListVariants({variant}), className)}
			{...props}
		/>
	);
}

function TabsTrigger({className, ...props}: TabsTriggerProps) {
	return (
		<TabsPrimitive.Tab
			data-slot="tabs-trigger"
			className={mergeClassName(styles.trigger, className)}
			{...props}
		/>
	);
}

function TabsContent({className, ...props}: TabsContentProps) {
	return (
		<TabsPrimitive.Panel
			data-slot="tabs-content"
			className={mergeClassName(styles.content, className)}
			{...props}
		/>
	);
}

export {Tabs, TabsList, TabsTrigger, TabsContent};

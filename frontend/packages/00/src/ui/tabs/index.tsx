/*
 * No "use client" here on purpose. Base UI's own parts are client components, so the wrappers may stay plain
 * modules, and `tabsListVariants` stays callable from Server Components.
 */
export {Tabs, TabsList, TabsTrigger, TabsContent} from "./tabs";
export type {TabsProps, TabsListProps, TabsTriggerProps, TabsContentProps} from "./tabs";
export {tabsListVariants} from "./variants";
export type {TabsListVariant, TabsListVariantProps} from "./variants";

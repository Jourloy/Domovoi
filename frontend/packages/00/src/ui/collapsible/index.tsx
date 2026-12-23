/*
 * No "use client" here on purpose: the wrappers have no hooks and the Base UI parts are client components themselves,
 * so the collapsible can be rendered by Server Components.
 */
export {Collapsible, CollapsibleTrigger, CollapsibleContent} from "./collapsible";
export type {CollapsibleProps, CollapsibleTriggerProps, CollapsibleContentProps} from "./collapsible";

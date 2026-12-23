/*
 * No "use client" here on purpose: the wrappers have no hooks and the Base UI parts are client components themselves,
 * so the scroll area can be rendered by Server Components.
 */
export {ScrollArea, ScrollBar} from "./scroll-area";
export type {ScrollAreaProps, ScrollBarProps} from "./scroll-area";

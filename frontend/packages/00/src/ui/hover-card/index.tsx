/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./hover-card`, which carries the
 * directive because `HoverCardContent` reads the portal container (a hook).
 */
export {HoverCard, HoverCardContent, HoverCardTrigger} from "./hover-card";
export type {HoverCardContentProps, HoverCardProps, HoverCardTriggerProps} from "./hover-card";

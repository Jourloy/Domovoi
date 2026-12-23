/*
 * No "use client" here on purpose: this entry only re-exports. The parts live in `./tooltip`, which carries the
 * directive because `TooltipContent` reads the portal container (a hook).
 */
export {Tooltip, TooltipContent, TooltipProvider, TooltipTrigger} from "./tooltip";
export type {
	TooltipContentProps,
	TooltipProps,
	TooltipProviderProps,
	TooltipTriggerProps,
} from "./tooltip";

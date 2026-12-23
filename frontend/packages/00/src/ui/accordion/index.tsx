/*
 * No "use client" here on purpose: the wrappers have no hooks and the Base UI parts are client components themselves,
 * so the accordion can be rendered by Server Components.
 */
export {Accordion, AccordionItem, AccordionTrigger, AccordionContent} from "./accordion";
export type {
	AccordionProps,
	AccordionItemProps,
	AccordionTriggerProps,
	AccordionContentProps,
} from "./accordion";

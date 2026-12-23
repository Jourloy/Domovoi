import {cn} from "../../utils";

/** What Base UI parts accept as `className`: a string or a function of the part's state. */
export type ClassNameProp<State> = string | ((state: State) => string | undefined) | undefined;

/**
 * Merges the component's own class names with the consumer's `className`, keeping Base UI's function form:
 * `<AccordionItem className={state => state.open ? "x" : undefined}>` still works.
 * Own classes come first, so a consumer class can override them.
 */
export function mergeClassName<State>(base: string | undefined, className: ClassNameProp<State>) {
	if (typeof className === "function") {
		return (state: State) => cn(base, className(state));
	}
	return cn(base, className);
}

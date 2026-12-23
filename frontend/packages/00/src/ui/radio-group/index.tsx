/*
 * No "use client" here on purpose: the wrappers are plain modules over Base UI parts, so Server Components can render them.
 */
export {RadioGroup, RadioGroupItem} from "./radio-group";
export type {RadioGroupProps, RadioGroupItemProps} from "./radio-group";

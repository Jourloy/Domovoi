/*
 * No "use client" here on purpose. Base UI's own Toggle is a client component, so the wrapper may stay a plain module,
 * and `toggleVariants` stays callable from Server Components.
 */
export {Toggle} from "./toggle";
export type {ToggleProps} from "./toggle";
export {toggleVariants} from "./variants";
export type {ToggleVariant, ToggleSize, ToggleVariantProps} from "./variants";

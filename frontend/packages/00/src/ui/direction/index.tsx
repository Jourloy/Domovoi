/*
 * No "use client" here on purpose: this file only re-exports. `DirectionProvider` and `useDirection` come from Base UI,
 * whose module carries the directive itself, exactly as in the shadcn base variant of `direction`.
 */
export {DirectionProvider, useDirection} from "@base-ui/react/direction-provider";
export type {DirectionProviderProps, TextDirection} from "@base-ui/react/direction-provider";

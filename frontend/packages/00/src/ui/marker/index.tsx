/*
 * No "use client" here on purpose: the parts are markup and `useRender`, and `markerVariants` must stay callable from
 * Server Components (a link marker: `<a className={markerVariants()}>`).
 */
export {Marker, MarkerIcon, MarkerContent} from "./marker";
export type {MarkerProps, MarkerIconProps, MarkerContentProps} from "./marker";
export {markerVariants} from "./variants";
export type {MarkerVariant, MarkerVariantProps} from "./variants";

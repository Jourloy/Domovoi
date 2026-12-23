/*
 * No "use client" here on purpose: the badge is markup and `useRender`, and `badgeVariants` must stay callable from
 * Server Components (a link badge: `<a className={badgeVariants({variant: "outline"})}>`).
 */
export {Badge} from "./badge";
export type {BadgeProps} from "./badge";
export {badgeVariants} from "./variants";
export type {BadgeVariant, BadgeVariantProps} from "./variants";

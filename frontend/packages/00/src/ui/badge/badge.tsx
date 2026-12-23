/*
 * No "use client": `useRender` only runs hooks in the browser (it checks `document`), so a Server Component can render a
 * badge, `render={<Link />}` included. `badgeVariants` lives in `variants.ts` without a directive.
 */
import {useRender} from "@base-ui/react/use-render";
import {badgeVariants, type BadgeVariantProps} from "./variants";

export type BadgeProps = useRender.ComponentProps<"span"> & BadgeVariantProps;

/**
 * A short label: a status or a counter. A `<span>` by default; `render` turns it into a link or a button
 * (`<Badge render={<a href="/changelog" />}>`). A badge that can be pressed gets a 44 px hit area and a focus ring.
 */
function Badge({className, variant, render, ...props}: BadgeProps) {
	const resolved = variant ?? "default";
	return useRender({
		defaultTagName: "span",
		props: {...props, className: badgeVariants({variant: resolved, className})},
		render,
		state: {slot: "badge", variant: resolved},
	});
}

export {Badge};

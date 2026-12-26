import {useId, type HTMLAttributes, type ReactNode} from "react";
import {cn} from "../../utils";
import type {AtmosphereLinkComponent} from "../AtmosphereButton";
import {AtmosphereFrameNavSpy} from "./spy";
import styles from "./frame-nav.module.css";
import {uiText} from "../../locale";

export type AtmosphereFrameNavItem = {
	/** Stable key and the value `current` matches. Default: `href`. */
	id?: string;
	/** `#section` follows the page (and is tracked by the scrollspy); anything else is a route. */
	href: string;
	label: ReactNode;
	/** A number or a short text after the label (the count of cases, of components). */
	count?: number | string;
};

/** A titled list of links inside one navigation: the catalog's «Формы», «Данные», and so on. */
export type AtmosphereFrameNavGroup = {
	/** Stable key; default: the position of the group. */
	id?: string;
	/** The visible title of the group. It names the list (`aria-labelledby`), so a screen reader hears «Формы, список из 7 элементов». */
	label: ReactNode;
	items: readonly AtmosphereFrameNavItem[];
};

export type AtmosphereFrameNavClassNames = Partial<
	Record<"list" | "item" | "link" | "dash" | "label" | "count" | "group" | "groupLabel", string>
>;

type AtmosphereFrameNavBaseProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {	/**
	 * The active item (its `id`, or its `href` when it has no id). Setting it makes the navigation controlled and turns
	 * the scrollspy off: a route link takes it from the router, for example `current={pathname}`.
	 */
	current?: string;
	/** Scrollspy over the `#id` links while `current` is not set. Default: on. */
	spy?: boolean;
	/**
	 * The link element for route hrefs, for example Next `Link`. Default: a plain `<a>`. `#` links are always plain anchors.
	 * The navigation is a server-renderable component, so a Server Component can pass `Link` straight in.
	 */
	linkComponent?: AtmosphereLinkComponent;
	/**
	 * `true` (default): the root is a `nav` landmark with a name. `false`: the root is a plain `div` without a role and without
	 * a default name, for a list that lives inside another navigation (so a page of fourteen lists has one `nav`, not fourteen).
	 */
	landmark?: boolean;
	classNames?: AtmosphereFrameNavClassNames;
};

/**
 * What the navigation lists: one flat list (`items`) or several titled lists in one landmark (`groups`, for a catalog or
 * documentation with dozens of routes in sections: the exception of 00.md section 20.3). Give one of them.
 */
export type AtmosphereFrameNavProps = AtmosphereFrameNavBaseProps &
	(
		| {items: readonly AtmosphereFrameNavItem[]; groups?: undefined}
		| {groups: readonly AtmosphereFrameNavGroup[]; items?: undefined}
	);

const keyOf = (item: AtmosphereFrameNavItem) => item.id ?? item.href;

/**
 * The navigation of a framed page (00.md section 20): a list of links with a long dash before the label
 * (the active one is marked by a longer dash, the ink colour and `aria-current`), optional counts and a scrollspy
 * over `#id` hrefs. A `nav` landmark: give it a name (`aria-label`, default «Разделы страницы»). `groups` puts several
 * titled lists into that one landmark; `landmark={false}` makes the root a plain `div` for a list inside another navigation.
 */
export function AtmosphereFrameNav({
	items,
	groups,
	current,
	spy = true,
	landmark = true,
	linkComponent: LinkComponent,
	classNames = {},
	className,
	...props
}: AtmosphereFrameNavProps) {
	const prefix = useId();
	const controlled = current !== undefined;
	const lists: readonly {key: string; label?: ReactNode; labelId?: string; items: readonly AtmosphereFrameNavItem[]}[] = groups
		? groups.map((group, index) => ({
				key: group.id ?? String(index),
				label: group.label,
				labelId: `${prefix}-group-${group.id ?? index}`,
				items: group.items,
			}))
		: [{key: "list", items: items ?? []}];
	const all = lists.flatMap(list => list.items);
	const tracked = all.some(item => item.href.startsWith("#") && item.href.length > 1);
	const labelProps =
		!landmark || props["aria-labelledby"] ? {} : {"aria-label": props["aria-label"] ?? uiText("Разделы страницы")};
	const Root = landmark ? "nav" : "div";
	return (
		<Root {...props} {...labelProps} data-slot="frame-nav" className={cn(styles.root, className)}>
			{lists.map(list => {
				const ul = (
					<ul
						key={list.key}
						className={cn(styles.list, classNames.list)}
						aria-labelledby={list.labelId}
					>
						{list.items.map(item => {
							const key = keyOf(item);
							const local = item.href.startsWith("#");
							const active = controlled && (current === key || current === item.href);
							const Link = local || !LinkComponent ? "a" : LinkComponent;
							return (
								<li key={key} className={cn(styles.item, classNames.item)}>
									<Link
										href={item.href}
										data-frame-nav-link=""
										aria-current={active ? (local ? "location" : "page") : undefined}
										className={cn(styles.link, classNames.link)}
									>
										<span className={cn(styles.dash, classNames.dash)} aria-hidden="true" />
										<span className={cn(styles.label, classNames.label)}>{item.label}</span>
										{item.count != null ? (
											<span className={cn(styles.count, classNames.count)}>{item.count}</span>
										) : null}
									</Link>
								</li>
							);
						})}
					</ul>
				);
				return groups ? (
					<div key={list.key} data-slot="frame-nav-group" className={cn(styles.group, classNames.group)}>
						<p id={list.labelId} className={cn(styles.groupLabel, classNames.groupLabel)}>
							{list.label}
						</p>
						{ul}
					</div>
				) : (
					ul
				);
			})}
			{!controlled && spy && tracked ? (
				<AtmosphereFrameNavSpy signature={all.map(item => `${keyOf(item)}\u0000${item.href}`).join("\u0001")} />
			) : null}
		</Root>
	);
}

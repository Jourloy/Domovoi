"use client";

import Link from "next/link";
import {useEffect, useId, useRef, useState, type ComponentPropsWithoutRef, type HTMLAttributes, type ReactNode} from "react";
import {cn} from "../../utils";
import type {AtmosphereLinkComponent} from "../AtmosphereButton";
import styles from "./chip-nav.module.css";
import {uiText} from "../../locale";

export type AtmosphereChipNavItem = {
	/** Stable key. Default: `href`. */
	id?: string;
	href: string;
	label: ReactNode;
	/** Marks the item of the current page (`aria-current="page"`). Default: `href` equals the `pathname` of the navigation. */
	current?: boolean;
};

export type AtmosphereChipNavLabels = {
	/** The name of the navigation landmark (the row of chips and the menu on a phone). */
	nav: string;
	/** The name of the menu button when the menu is closed. */
	openMenu: string;
	/** The name of the menu button when the menu is open. */
	closeMenu: string;
};

const defaultLabels: AtmosphereChipNavLabels = {
	get nav() {
		return uiText("Разделы страницы");
	},
	get openMenu() {
		return uiText("Открыть меню");
	},
	get closeMenu() {
		return uiText("Закрыть меню");
	},
};

export type AtmosphereChipNavClassNames = Partial<
	Record<"bar" | "brand" | "list" | "chip" | "action" | "actions" | "burger" | "panel", string>
>;

export type AtmosphereChipNavProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {
	/** The first chip: the mark and the name of the product, a link to the start of the page. */
	brand: {
		href: string;
		/** The name of the product, set in the heading face. */
		label: ReactNode;
		/** A small pixel mark before the name (an `AtmosphereIcon` or the mark of the product), 22 px tall. */
		mark?: ReactNode;
		/** The accessible name of the link, when the visible name is not enough: «Ритм, в начало страницы». */
		ariaLabel?: string;
	};
	/** The sections, each its own chip on a wide screen and a row of the menu on a phone. */
	items: readonly AtmosphereChipNavItem[];
	/** The main action: the inked chip with a shadow in the signature of the product. On a phone it is the last row of the menu. */
	action?: {href: string; label: ReactNode};
	/**
	 * Anything else at the right end, before the menu button: a dialog trigger, a switch. Dress it with `atmosphereChipClass()` so it is a chip.
	 * Hidden below 481 px, where the room belongs to the brand and the menu button.
	 */
	trailing?: ReactNode;
	/** The current route. An item whose `href` equals it is marked `aria-current="page"`. */
	pathname?: string;
	/** The link element for route hrefs, for example Next `Link` (the default, as in `AtmosphereLink`). `#` hrefs are plain anchors. */
	linkComponent?: AtmosphereLinkComponent;
	labels?: Partial<AtmosphereChipNavLabels>;
	/**
	 * `true` (default): the bar floats over the first block of the page (sticky, pulled up under itself by a negative margin so the block keeps
	 * its place) and takes no pointer outside the chips. `false`: a sticky bar in the flow, with its own height.
	 */
	float?: boolean;
	classNames?: AtmosphereChipNavClassNames;
};

type ChipLinkProps = ComponentPropsWithoutRef<"a"> & {
	href: string;
	linkComponent: AtmosphereLinkComponent;
	"data-slot"?: string;
};

/** A route href goes through the link component of the app, a `#section` href is a plain anchor. */
function ChipLink({href, linkComponent: LinkComponent, children, ...props}: ChipLinkProps) {
	if (href.startsWith("#")) {
		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	}
	return (
		<LinkComponent href={href} {...props}>
			{children}
		</LinkComponent>
	);
}

/** Three pixel bars: the closed menu. 14 x 10, one rectangle per bar. */
function BurgerGlyph() {
	return (
		<svg viewBox="0 0 14 10" width={14} height={10} aria-hidden="true" focusable="false" shapeRendering="crispEdges" className={styles.glyph}>
			<path d="M0 0h14v2H0zM0 4h14v2H0zM0 8h14v2H0z" fill="currentColor" />
		</svg>
	);
}

/** A pixel cross: the open menu. Two diagonals of 2 px steps on a 12 x 12 grid. */
function CrossGlyph() {
	return (
		<svg viewBox="0 0 12 12" width={12} height={12} aria-hidden="true" focusable="false" shapeRendering="crispEdges" className={styles.glyph}>
			<path
				d="M0 0h2v2H0zM2 2h2v2H2zM4 4h2v2H4zM6 6h2v2H6zM8 8h2v2H8zM10 10h2v2h-2zM10 0h2v2h-2zM8 2h2v2H8zM6 4h2v2H6zM4 6h2v2H4zM2 8h2v2H2zM0 10h2v2H0z"
				fill="currentColor"
			/>
		</svg>
	);
}

/**
 * The header as a row of separate small chips ("Окна" edition of 00): every item is its own rectangle with a one-pixel line and a hard small
 * shadow, like the buttons of a first-generation desktop. A chip turns over when it is hovered or open and sits down on its shadow when it
 * is pressed. The main action is the inked chip with a shadow in the signature of the product. Below 900 px the sections move into a menu
 * that the burger chip opens under the bar; Escape and a click outside close it, and focus returns to the burger.
 */
export function AtmosphereChipNav({
	brand,
	items,
	action,
	trailing,
	pathname,
	linkComponent: LinkComponent = Link,
	labels: labelOverrides,
	float = true,
	classNames = {},
	className,
	...props
}: AtmosphereChipNavProps) {
	const labels = {...defaultLabels, ...labelOverrides};
	const [open, setOpen] = useState(false);
	const panelId = useId();
	const rootRef = useRef<HTMLElement>(null);
	const burgerRef = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (!open) return;
		const close = (restoreFocus: boolean) => {
			setOpen(false);
			if (restoreFocus) burgerRef.current?.focus();
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") close(true);
		};
		const onPointer = (event: PointerEvent) => {
			if (!rootRef.current?.contains(event.target as Node)) close(false);
		};
		// A resize to the wide layout leaves the menu with nothing to open under, so it closes.
		const wide = window.matchMedia("(min-width: 900px)");
		const onWide = () => wide.matches && close(false);
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPointer);
		wide.addEventListener("change", onWide);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPointer);
			wide.removeEventListener("change", onWide);
		};
	}, [open]);

	const currentOf = (item: AtmosphereChipNavItem) => item.current ?? (pathname !== undefined && item.href === pathname);

	return (
		<header
			{...props}
			ref={rootRef}
			className={cn(styles.header, className)}
			data-slot="chip-nav"
			data-float={float ? "true" : "false"}
			data-open={open ? "true" : "false"}
		>
			<div className={cn(styles.bar, classNames.bar)}>
				<ChipLink
					href={brand.href}
					linkComponent={LinkComponent}
					className={cn(styles.chip, styles.hit, styles.brand, classNames.chip, classNames.brand)}
					aria-label={brand.ariaLabel}
					data-slot="chip-nav-brand"
				>
					{brand.mark ? <span className={styles.mark}>{brand.mark}</span> : null}
					<span className={styles.name}>{brand.label}</span>
				</ChipLink>
				<nav aria-label={labels.nav} className={styles.menu}>
					<ul className={cn(styles.list, classNames.list)}>
						{items.map(item => (
							<li key={item.id ?? item.href}>
								<ChipLink
									href={item.href}
									linkComponent={LinkComponent}
									className={cn(styles.chip, styles.hit, classNames.chip)}
									aria-current={currentOf(item) ? "page" : undefined}
									data-slot="chip-nav-item"
								>
									{item.label}
								</ChipLink>
							</li>
						))}
					</ul>
				</nav>
				<div className={cn(styles.actions, classNames.actions)}>
					{trailing ? <div className={styles.trailing}>{trailing}</div> : null}
					{action ? (
						<ChipLink
							href={action.href}
							linkComponent={LinkComponent}
							className={cn(styles.chip, styles.hit, styles.action, styles.actionBar, classNames.chip, classNames.action)}
							data-slot="chip-nav-action"
						>
							{action.label}
						</ChipLink>
					) : null}
					<button
						ref={burgerRef}
						type="button"
						className={cn(styles.chip, styles.hit, styles.burger, classNames.burger)}
						aria-label={open ? labels.closeMenu : labels.openMenu}
						aria-expanded={open}
						aria-controls={panelId}
						onClick={() => setOpen(value => !value)}
					>
						{open ? <CrossGlyph /> : <BurgerGlyph />}
					</button>
				</div>
				<nav id={panelId} aria-label={labels.nav} hidden={!open} className={cn(styles.panel, classNames.panel)}>
					<ul>
						{items.map(item => (
							<li key={item.id ?? item.href}>
								<ChipLink
									href={item.href}
									linkComponent={LinkComponent}
									onClick={() => setOpen(false)}
									aria-current={currentOf(item) ? "page" : undefined}
								>
									{item.label}
								</ChipLink>
							</li>
						))}
						{action ? (
							<li>
								<ChipLink
									href={action.href}
									linkComponent={LinkComponent}
									onClick={() => setOpen(false)}
									className={styles.panelAction}
								>
									{action.label}
								</ChipLink>
							</li>
						) : null}
					</ul>
				</nav>
			</div>
		</header>
	);
}

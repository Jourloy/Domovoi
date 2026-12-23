import Link from "next/link";
import type {ComponentPropsWithRef, ReactNode} from "react";
import {cn} from "../../utils";
import type {AtmosphereLinkComponent} from "../AtmosphereButton";
import styles from "./link-action.module.css";

export type AtmosphereLinkActionTone = "primary" | "default";

type LinkActionBase = {
	/** `primary`: the main action of the screen, its underline is the signature of the product. `default`: the ink underline. */
	tone?: AtmosphereLinkActionTone;
	/** The pixel arrow after the word, which steps forward on hover. Default on for `primary`, off for `default`. */
	arrow?: boolean;
	/** The magnetic pull towards a fine pointer (`data-a00-magnetic`). Default on for `primary`. */
	magnetic?: boolean;
	className?: string;
	/** The words of the action: a short verb phrase. Join short words with a no-break space. */
	children: ReactNode;
};

type LinkActionAnchor = Omit<ComponentPropsWithRef<"a">, "children" | "className" | "href"> & {
	/** The destination. With it the action is a link. */
	href: string;
	/** The link component; `next/link` by default, as in `AtmosphereLink`. */
	linkComponent?: AtmosphereLinkComponent;
};

type LinkActionButton = Omit<ComponentPropsWithRef<"button">, "children" | "className"> & {
	/** No `href`: the action is a button (a handler, a form submit). */
	href?: undefined;
};

export type AtmosphereLinkActionProps = LinkActionBase & (LinkActionAnchor | LinkActionButton);

/** The pixel arrow of the action: nine cells square, one rectangle per run of cells, `currentColor`-free (the colour is the CSS `color` of the box). */
const ARROW = [
	"....x....",
	".....x...",
	"......x..",
	".......x.",
	"xxxxxxxxx",
	".......x.",
	"......x..",
	".....x...",
	"....x....",
] as const;

const ARROW_PATH = (() => {
	let d = "";
	ARROW.forEach((row, y) => {
		let x = 0;
		while (x < row.length) {
			if (row[x] !== "x") {
				x += 1;
				continue;
			}
			let end = x;
			while (end < row.length && row[end] === "x") end += 1;
			d += `M${x} ${y}h${end - x}v1h-${end - x}z`;
			x = end;
		}
	});
	return d;
})();

/**
 * The class of the action, for an element that is not rendered by `AtmosphereLinkAction`, such as the trigger of a dialog:
 * `<DialogTrigger render={<button className={atmosphereLinkActionClass()} />}>`. The text inside goes into a `<span>` of
 * `atmosphereLinkActionTextClass` so that the underline is drawn under the words and not under the box.
 */
export function atmosphereLinkActionClass({tone = "default", className}: {tone?: AtmosphereLinkActionTone; className?: string} = {}) {
	return cn(styles.cta, tone === "primary" && styles.primary, className);
}

/** The class of the words of the action: the underline lives here. */
export const atmosphereLinkActionTextClass = styles.text as string;

function Content({children, arrow}: {children: ReactNode; arrow: boolean}) {
	return (
		<>
			<span className={styles.text}>{children}</span>
			{arrow ? (
				<svg
					viewBox="0 0 9 9"
					aria-hidden="true"
					focusable="false"
					shapeRendering="crispEdges"
					className={styles.arrow}
				>
					<path d={ARROW_PATH} fill="currentColor" stroke="none" />
				</svg>
			) : null}
		</>
	);
}

/**
 * A call to action as a huge underlined word instead of a button ("Окна" edition of 00): Lora at the size of a small heading, a thick
 * underline under the descenders that steps away from the word on hover (a transition, not a loop), and, on the main action, a pixel
 * arrow. With `href` it is a link; without it, a button. At most two such actions stand in one place; the main one is `primary`.
 */
export function AtmosphereLinkAction({tone = "primary", arrow, magnetic, className, children, ...props}: AtmosphereLinkActionProps) {
	const classes = atmosphereLinkActionClass({tone, className});
	const magnet = (magnetic ?? tone === "primary") ? "" : undefined;
	const showArrow = arrow ?? tone === "primary";
	if (props.href !== undefined) {
		const {linkComponent: LinkComponent = Link, target, rel, ...anchor} = props;
		return (
			<LinkComponent
				{...anchor}
				target={target}
				rel={rel ?? (target === "_blank" ? "noopener noreferrer" : undefined)}
				className={classes}
				data-slot="link-action"
				data-tone={tone}
				data-a00-magnetic={magnet}
			>
				<Content arrow={showArrow}>{children}</Content>
			</LinkComponent>
		);
	}
	const {type = "button", ...button} = props;
	return (
		<button
			{...button}
			type={type}
			className={classes}
			data-slot="link-action"
			data-tone={tone}
			data-a00-magnetic={magnet}
		>
			<Content arrow={showArrow}>{children}</Content>
		</button>
	);
}

export type AtmosphereLinkActionsProps = {
	className?: string;
	children: ReactNode;
};

/** The row of the actions of one place: they stand side by side on a wide screen and one under the other on a phone. */
export function AtmosphereLinkActions({className, children}: AtmosphereLinkActionsProps) {
	return (
		<div className={cn(styles.links, className)} data-slot="link-actions">
			{children}
		</div>
	);
}

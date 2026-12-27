import Link from "next/link";
import type {ComponentPropsWithoutRef, ReactNode} from "react";
import {atmosphereInkSurfaceProps} from "../../ink-scope";
import {cn} from "../../utils";
import type {AtmosphereLinkComponent, AtmosphereLinkProps} from "../AtmosphereButton";
import {AtmosphereShell} from "../AtmosphereSection";
import {AtmosphereWordmark, type AtmosphereWordmarkProps} from "../AtmosphereWordmark";
import styles from "./atmosphere-footer.module.css";

export type AtmosphereFooterLink = Omit<AtmosphereLinkProps, "children"> & {
	label: ReactNode;
	emphasis?: boolean;
};

export type AtmosphereFooterBrand = {
	name: ReactNode;
	href?: string;
	mark?: ReactNode;
	ariaLabel?: string;
};

export type AtmosphereFooterGroup = {
	id: string;
	title: string;
	ariaLabel?: string;
	links?: readonly AtmosphereFooterLink[];
	/** Additional controls, such as cookie settings, below the links. */
	content?: ReactNode;
	className?: string;
};

export type AtmosphereFooterSupport = {
	title: ReactNode;
	description?: ReactNode;
	links?: readonly AtmosphereFooterLink[];
	content?: ReactNode;
};

export type AtmosphereFooterClassNames = Partial<
	Record<
		| "root"
		| "shell"
		| "grid"
		| "watermark"
		| "wordmark"
		| "brand"
		| "brandLink"
		| "brandMark"
		| "brandName"
		| "description"
		| "legalDetails"
		| "support"
		| "heading"
		| "group"
		| "links"
		| "link"
		| "content"
		| "bottom"
		| "copyright"
		| "bottomLinks",
		string
	>
>;

export type AtmosphereFooterProps = ComponentPropsWithoutRef<"footer"> & {
	/**
	 * `cast`: the end of a page of the "Cast" edition, inside its `AtmosphereCast` (00.md section 20.19). An ink surface with larger
	 * text and all the groups in one row; `bottomContent` stands in a row of controls on the right.
	 */
	variant?: "paper" | "cast";
	/** What stands above the columns from edge to edge: `AtmosphereCastWord`. Only with `variant="cast"`. */
	word?: ReactNode;
	brand: AtmosphereFooterBrand;
	description?: ReactNode;
	legalDetails?: ReactNode;
	support?: AtmosphereFooterSupport;
	groups?: readonly AtmosphereFooterGroup[];
	/** Decorative text only; omitted by default. */
	watermark?: string;
	/**
	 * The name of the product as a faint watermark behind the content of the footer, fitted to the width of its shell exactly and
	 * centred in the footer (00.md section 20.8). A string is the text; an object is the props of
	 * `AtmosphereWordmark` (`text`; `crop` has no effect). The footer keeps its padding and
	 * clips the word at its edges. Independent of `watermark`, which keeps working unchanged (a fixed size, centred).
	 */
	wordmark?: string | AtmosphereWordmarkProps;
	copyright?: ReactNode;
	bottomLinks?: readonly AtmosphereFooterLink[];
	bottomContent?: ReactNode;
	classNames?: AtmosphereFooterClassNames;
	linkComponent?: AtmosphereLinkComponent;
};

function FooterAnchor({
	linkComponent: LinkComponent,
	href,
	target,
	rel,
	...props
}: AtmosphereLinkProps & {linkComponent: AtmosphereLinkComponent}) {
	// Routers handle local paths; browser protocols, external URLs and fragments
	// retain native anchor behavior even with a custom router adapter.
	const Component = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(href) ? "a" : LinkComponent;
	return (
		<Component
			{...props}
			href={href}
			target={target}
			rel={rel ?? (target === "_blank" ? "noopener noreferrer" : undefined)}
		/>
	);
}

function FooterLinks({
	links,
	className,
	linkClassName,
	linkComponent,
}: {
	links: readonly AtmosphereFooterLink[];
	className?: string;
	linkClassName?: string;
	linkComponent: AtmosphereLinkComponent;
}) {
	if (!links.length) return null;
	return (
		<ul className={cn(styles.links, className)}>
			{links.map(({label, emphasis, className: itemClassName, ...link}, index) => (
				<li key={`${link.href}-${index}`}>
					<FooterAnchor
						{...link}
						linkComponent={linkComponent}
						className={cn(
							styles.link,
							emphasis && styles.emphasis,
							linkClassName,
							itemClassName
						)}
					>
						{label}
					</FooterAnchor>
				</li>
			))}
		</ul>
	);
}

/** Shared marketing footer; all product content and destinations belong to the host. */
export function AtmosphereFooter({
	variant = "paper",
	word,
	brand,
	description,
	legalDetails,
	support,
	groups = [],
	watermark,
	wordmark,
	copyright,
	bottomLinks = [],
	bottomContent,
	classNames = {},
	linkComponent = Link,
	className,
	children,
	...props
}: AtmosphereFooterProps) {
	const visibleGroups = groups.filter(group => group.links?.length || group.content);
	const columnCount = 1 + Number(Boolean(support)) + visibleGroups.length;
	const brandContent = (
		<>
			{brand.mark != null ? (
				<span className={cn(styles.brandMark, classNames.brandMark)} aria-hidden="true">
					{brand.mark}
				</span>
			) : null}
			<span className={cn(styles.brandName, classNames.brandName)}>{brand.name}</span>
		</>
	);

	const wordmarkProps: AtmosphereWordmarkProps | null = wordmark
		? typeof wordmark === "string"
			? {text: wordmark}
			: wordmark
		: null;

	const cast = variant === "cast";
	const rootClass = cn(styles.root, cast && styles.cast, classNames.root, className);

	return (
		<footer
			{...props}
			{...(cast ? atmosphereInkSurfaceProps(rootClass) : {className: rootClass})}
			data-has-wordmark={wordmarkProps ? "" : undefined}
		>
			{watermark ? (
				<div aria-hidden="true" className={cn(styles.watermark, classNames.watermark)}>
					<span>{watermark}</span>
				</div>
			) : null}
			{cast && word != null ? <div className={styles.word}>{word}</div> : null}
			<AtmosphereShell
				className={cn(styles.shellFull, wordmarkProps && styles.shellWord, classNames.shell)}
			>
				<div className={cn(styles.grid, classNames.grid)} data-columns={columnCount}>
					<div className={cn(styles.brand, classNames.brand)}>
						{brand.href ? (
							<FooterAnchor
								href={brand.href}
								aria-label={brand.ariaLabel}
								linkComponent={linkComponent}
								className={cn(styles.brandLink, classNames.brandLink)}
							>
								{brandContent}
							</FooterAnchor>
						) : (
							<div className={cn(styles.brandLink, classNames.brandLink)}>
								{brandContent}
							</div>
						)}
						{description != null ? (
							<div className={cn(styles.description, classNames.description)}>
								{description}
							</div>
						) : null}
						{legalDetails != null ? (
							<div className={cn(styles.legalDetails, classNames.legalDetails)}>
								{legalDetails}
							</div>
						) : null}
					</div>
					{support ? (
						<div className={cn(styles.support, classNames.support)}>
							<h2 className={cn(styles.heading, classNames.heading)}>{support.title}</h2>
							{support.description != null ? (
								<div className={styles.supportDescription}>{support.description}</div>
							) : null}
							<FooterLinks
								links={support.links ?? []}
								className={cn(classNames.links, styles.supportLinks)}
								linkClassName={classNames.link}
								linkComponent={linkComponent}
							/>
							{support.content}
						</div>
					) : null}
					{visibleGroups.map(group => (
						<nav
							key={group.id}
							aria-label={group.ariaLabel ?? group.title}
							className={cn(styles.group, classNames.group, group.className)}
						>
							<h2 className={cn(styles.heading, classNames.heading)}>{group.title}</h2>
							<FooterLinks
								links={group.links ?? []}
								className={classNames.links}
								linkClassName={classNames.link}
								linkComponent={linkComponent}
							/>
							{group.content}
						</nav>
					))}
				</div>
				{children != null ? (
					<div className={cn(styles.content, classNames.content)}>{children}</div>
				) : null}
				{copyright != null || bottomLinks.length > 0 || bottomContent != null ? (
					<div className={cn(styles.bottom, classNames.bottom)}>
						{copyright != null ? (
							<div className={cn(styles.copyright, classNames.copyright)}>{copyright}</div>
						) : null}
						<FooterLinks
							links={bottomLinks}
							className={cn(styles.bottomLinks, classNames.bottomLinks)}
							linkClassName={cn(styles.bottomLink, classNames.link)}
							linkComponent={linkComponent}
						/>
						{cast && bottomContent != null ? <div className={styles.controls}>{bottomContent}</div> : bottomContent}
					</div>
				) : null}
				{wordmarkProps ? (
					<AtmosphereWordmark
						{...wordmarkProps}
						className={cn(styles.wordmark, classNames.wordmark, wordmarkProps.className)}
					/>
				) : null}
			</AtmosphereShell>
		</footer>
	);
}

/*
 * No "use client": the parts are plain markup, and `useRender` only runs hooks in the browser (it checks `document`),
 * so the whole family can be rendered by Server Components.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {ChevronRightIcon, EllipsisIcon} from "lucide-react";
import {cn} from "../../utils";
import styles from "./breadcrumb.module.css";
import {uiText} from "../../locale";

export type BreadcrumbProps = ComponentProps<"nav">;
export type BreadcrumbListProps = ComponentProps<"ol">;
export type BreadcrumbItemProps = ComponentProps<"li">;
export type BreadcrumbLinkProps = useRender.ComponentProps<"a">;
export type BreadcrumbPageProps = ComponentProps<"span">;
export type BreadcrumbSeparatorProps = ComponentProps<"li">;
export type BreadcrumbEllipsisProps = ComponentProps<"span"> & {
	/** Spoken name of the collapsed part. Russian by default. */
	label?: string;
};

function Breadcrumb({className, ...props}: BreadcrumbProps) {
	return (
		<nav
			aria-label={uiText("Навигационная цепочка")}
			data-slot="breadcrumb"
			className={cn(styles.root, className)}
			{...props}
		/>
	);
}

function BreadcrumbList({className, ...props}: BreadcrumbListProps) {
	return <ol data-slot="breadcrumb-list" className={cn(styles.list, className)} {...props} />;
}

function BreadcrumbItem({className, ...props}: BreadcrumbItemProps) {
	return <li data-slot="breadcrumb-item" className={cn(styles.item, className)} {...props} />;
}

/** A link of the path: an `<a>`, or any element through `render` (`render={<Link href="/…" />}` for client routing). */
function BreadcrumbLink({className, render, ...props}: BreadcrumbLinkProps) {
	return useRender({
		defaultTagName: "a",
		props: {...props, className: cn(styles.link, className)},
		render,
		state: {slot: "breadcrumb-link"},
	});
}

/** The current page: not a link, but announced as the current location. */
function BreadcrumbPage({className, ...props}: BreadcrumbPageProps) {
	return (
		<span
			data-slot="breadcrumb-page"
			role="link"
			aria-disabled="true"
			aria-current="page"
			className={cn(styles.page, className)}
			{...props}
		/>
	);
}

function BreadcrumbSeparator({children, className, ...props}: BreadcrumbSeparatorProps) {
	return (
		<li
			data-slot="breadcrumb-separator"
			role="presentation"
			aria-hidden="true"
			className={cn(styles.separator, className)}
			{...props}
		>
			{children ?? <ChevronRightIcon strokeWidth={1.5} />}
		</li>
	);
}

/** Marks a collapsed part of the path. Sits in an `<li>`, alone or inside the trigger of a menu with the hidden parts. */
function BreadcrumbEllipsis({className, label = uiText("Скрытые разделы"), ...props}: BreadcrumbEllipsisProps) {
	return (
		<span data-slot="breadcrumb-ellipsis" className={cn(styles.ellipsis, className)} {...props}>
			<EllipsisIcon strokeWidth={1.5} aria-hidden="true" />
			<span className={styles.srOnly}>{label}</span>
		</span>
	);
}

export {
	Breadcrumb,
	BreadcrumbList,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbPage,
	BreadcrumbSeparator,
	BreadcrumbEllipsis,
};

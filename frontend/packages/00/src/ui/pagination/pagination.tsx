/*
 * No "use client": plain markup and `useRender`, which only runs hooks in the browser, so Server Components can
 * render the whole control. The link takes its look from `buttonVariants` of the ready `button`, not from Base UI's
 * Button: a page link stays an `<a>` with the role of a link.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {ChevronLeftIcon, ChevronRightIcon, EllipsisIcon} from "lucide-react";
import {cn} from "../../utils";
import {buttonVariants, type ButtonVariantProps} from "../button";
import styles from "./pagination.module.css";
import {uiText} from "../../locale";

export type PaginationProps = ComponentProps<"nav">;
export type PaginationContentProps = ComponentProps<"ul">;
export type PaginationItemProps = ComponentProps<"li">;
export type PaginationLinkProps = {
	/** The current page: `aria-current="page"`, framed and in weight 600. */
	isActive?: boolean;
} & Pick<ButtonVariantProps, "size"> &
	useRender.ComponentProps<"a">;
export type PaginationPreviousProps = PaginationLinkProps & {
	/**
	 * Visible text next to the arrow; hidden below 640 px. The accessible name follows it: the default text gives
	 * "Предыдущая страница", a custom text becomes the name itself, `aria-label` overrides both.
	 */
	text?: string;
};
export type PaginationNextProps = PaginationPreviousProps;
export type PaginationEllipsisProps = ComponentProps<"span"> & {
	/** Spoken name of the gap in the page list. Russian by default. */
	label?: string;
};

function Pagination({className, ...props}: PaginationProps) {
	return (
		<nav
			role="navigation"
			aria-label={uiText("Постраничная навигация")}
			data-slot="pagination"
			className={cn(styles.root, className)}
			{...props}
		/>
	);
}

function PaginationContent({className, ...props}: PaginationContentProps) {
	return <ul data-slot="pagination-content" className={cn(styles.content, className)} {...props} />;
}

function PaginationItem(props: PaginationItemProps) {
	return <li data-slot="pagination-item" {...props} />;
}

/**
 * A page link. By default an `<a>`; `render={<Link href="/…" />}` hands the element to a router link. The current
 * page is `outline`, the others `ghost`, both from `buttonVariants`.
 */
function PaginationLink({className, isActive, size = "icon", render, ...props}: PaginationLinkProps) {
	return useRender({
		defaultTagName: "a",
		props: {
			"aria-current": isActive ? "page" : undefined,
			"data-slot": "pagination-link",
			"data-active": isActive ? true : undefined,
			...props,
			className: cn(buttonVariants({variant: isActive ? "outline" : "ghost", size}), styles.link, className),
		},
		render,
	});
}

function PaginationPrevious({
	className,
	text,
	size = "default",
	"aria-label": ariaLabel,
	...props
}: PaginationPreviousProps) {
	return (
		<PaginationLink
			aria-label={ariaLabel ?? (text === undefined ? uiText("Предыдущая страница") : text)}
			size={size}
			className={cn(styles.step, className)}
			{...props}
		>
			<ChevronLeftIcon data-icon="inline-start" className={styles.arrow} strokeWidth={1.5} aria-hidden="true" />
			<span className={styles.text}>{text ?? uiText("Предыдущая")}</span>
		</PaginationLink>
	);
}

function PaginationNext({
	className,
	text,
	size = "default",
	"aria-label": ariaLabel,
	...props
}: PaginationNextProps) {
	return (
		<PaginationLink
			aria-label={ariaLabel ?? (text === undefined ? uiText("Следующая страница") : text)}
			size={size}
			className={cn(styles.step, className)}
			{...props}
		>
			<span className={styles.text}>{text ?? uiText("Следующая")}</span>
			<ChevronRightIcon data-icon="inline-end" className={styles.arrow} strokeWidth={1.5} aria-hidden="true" />
		</PaginationLink>
	);
}

/** A gap in a long page list. Unlike shadcn it stays in the accessibility tree, so the gap is announced. */
function PaginationEllipsis({className, label = uiText("Другие страницы"), ...props}: PaginationEllipsisProps) {
	return (
		<span data-slot="pagination-ellipsis" className={cn(styles.ellipsis, className)} {...props}>
			<EllipsisIcon strokeWidth={1.5} aria-hidden="true" />
			<span className={styles.srOnly}>{label}</span>
		</span>
	);
}

export {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
};

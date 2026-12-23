/*
 * No "use client": `useRender` only runs hooks in the browser (it checks `document`), so the whole family renders in
 * Server Components. Every text component takes `render`, so the tag can change while the look stays:
 * `<TypographyH1 render={<h2 />}>`, `<TypographyList render={<ol />}>`. The look of a heading is its level (00.md 5.3):
 * the component names it, so a heading that has to follow the structure of the page is the component of that level.
 */
import type {ComponentProps} from "react";
import {useRender} from "@base-ui/react/use-render";
import {cn} from "../../utils";
import styles from "./typography.module.css";

export type TypographyH1Props = useRender.ComponentProps<"h1">;
export type TypographyH2Props = useRender.ComponentProps<"h2">;
export type TypographyH3Props = useRender.ComponentProps<"h3">;
export type TypographyH4Props = useRender.ComponentProps<"h4">;
export type TypographyPProps = useRender.ComponentProps<"p">;
export type TypographyBlockquoteProps = useRender.ComponentProps<"blockquote">;
export type TypographyListProps = useRender.ComponentProps<"ul">;
export type TypographyInlineCodeProps = useRender.ComponentProps<"code">;
export type TypographyLeadProps = useRender.ComponentProps<"p">;
export type TypographyLargeProps = useRender.ComponentProps<"div">;
export type TypographySmallProps = useRender.ComponentProps<"small">;
export type TypographyMutedProps = useRender.ComponentProps<"p">;
export type TypographyTableProps = ComponentProps<"table"> & {
	/** Props of the box around the table: its border, the horizontal scroll. */
	containerProps?: ComponentProps<"div">;
};

/** Level 1 (00.md section 5.3): Lora 700, 36 to 52 px (`--a00-heading-1-*`). One per page. */
function TypographyH1({className, render, ...props}: TypographyH1Props) {
	return useRender({
		defaultTagName: "h1",
		props: {...props, className: cn(styles.h1, className)},
		render,
		state: {slot: "typography-h1"},
	});
}

/** Level 2: Lora 600, 28 to 32 px (`--a00-heading-2-*`). Sections, standalone cards and layers. */
function TypographyH2({className, render, ...props}: TypographyH2Props) {
	return useRender({
		defaultTagName: "h2",
		props: {...props, className: cn(styles.h2, className)},
		render,
		state: {slot: "typography-h2"},
	});
}

/** Level 3: Lora 500, 24px (`--a00-heading-3-*`). A card or a group inside a level 2 block; the last Lora level. */
function TypographyH3({className, render, ...props}: TypographyH3Props) {
	return useRender({
		defaultTagName: "h3",
		props: {...props, className: cn(styles.h3, className)},
		render,
		state: {slot: "typography-h3"},
	});
}

/** Row-level heading: Geist 600, 18px (a heading of a list row or a label block, not a card title). */
function TypographyH4({className, render, ...props}: TypographyH4Props) {
	return useRender({
		defaultTagName: "h4",
		props: {...props, className: cn(styles.h4, className)},
		render,
		state: {slot: "typography-h4"},
	});
}

/** Body text: Geist 400, 16px, line height 1.6, at most 68 characters wide. */
function TypographyP({className, render, ...props}: TypographyPProps) {
	return useRender({
		defaultTagName: "p",
		props: {...props, className: cn(styles.p, className)},
		render,
		state: {slot: "typography-p"},
	});
}

/** A quotation: a 2px ink rule at the start, Geist 18px (no italic: the package ships none). */
function TypographyBlockquote({className, render, ...props}: TypographyBlockquoteProps) {
	return useRender({
		defaultTagName: "blockquote",
		props: {...props, className: cn(styles.blockquote, className)},
		render,
		state: {slot: "typography-blockquote"},
	});
}

/** A bulleted list; `render={<ol />}` makes it numbered. */
function TypographyList({className, render, ...props}: TypographyListProps) {
	return useRender({
		defaultTagName: "ul",
		props: {...props, className: cn(styles.list, className)},
		render,
		state: {slot: "typography-list"},
	});
}

/** Code, a key or an identifier inline: IBM Plex Mono on a soft plate. */
function TypographyInlineCode({className, render, ...props}: TypographyInlineCodeProps) {
	return useRender({
		defaultTagName: "code",
		props: {...props, className: cn(styles.inlineCode, className)},
		render,
		state: {slot: "typography-inline-code"},
	});
}

/** The lead paragraph under a title: Geist 400, 18px, muted. */
function TypographyLead({className, render, ...props}: TypographyLeadProps) {
	return useRender({
		defaultTagName: "p",
		props: {...props, className: cn(styles.lead, className)},
		render,
		state: {slot: "typography-lead"},
	});
}

/** A stressed line: Geist 600, 18px. */
function TypographyLarge({className, render, ...props}: TypographyLargeProps) {
	return useRender({
		defaultTagName: "div",
		props: {...props, className: cn(styles.large, className)},
		render,
		state: {slot: "typography-large"},
	});
}

/** A caption or a note: Geist 500, 13px. */
function TypographySmall({className, render, ...props}: TypographySmallProps) {
	return useRender({
		defaultTagName: "small",
		props: {...props, className: cn(styles.small, className)},
		render,
		state: {slot: "typography-small"},
	});
}

/** A quiet hint: Geist 400, 14px, muted. */
function TypographyMuted({className, render, ...props}: TypographyMutedProps) {
	return useRender({
		defaultTagName: "p",
		props: {...props, className: cn(styles.muted, className)},
		render,
		state: {slot: "typography-muted"},
	});
}

/**
 * A table in a bordered box that scrolls sideways when the columns do not fit. `align="center" | "right"` on a cell
 * is honoured; numbers use tabular figures. A box that scrolls needs a name and the keyboard:
 * `containerProps={{role: "region", "aria-label": "…", tabIndex: 0}}`.
 */
function TypographyTable({className, containerProps, ...props}: TypographyTableProps) {
	const {className: containerClassName, ...restContainer} = containerProps ?? {};
	return (
		<div
			data-slot="typography-table-container"
			className={cn(styles.tableContainer, containerClassName)}
			{...restContainer}
		>
			<table data-slot="typography-table" className={cn(styles.table, className)} {...props} />
		</div>
	);
}

export {
	TypographyH1,
	TypographyH2,
	TypographyH3,
	TypographyH4,
	TypographyP,
	TypographyBlockquote,
	TypographyList,
	TypographyInlineCode,
	TypographyLead,
	TypographyLarge,
	TypographySmall,
	TypographyMuted,
	TypographyTable,
};

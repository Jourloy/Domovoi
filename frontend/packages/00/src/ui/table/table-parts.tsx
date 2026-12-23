/*
 * No "use client": plain markup with classes, so a Server Component renders the parts of a table (the rows of a long
 * list included) without sending them to the browser as client components. Only `Table` itself is a client module.
 */
import type {ComponentProps} from "react";
import {cn} from "../../utils";
import styles from "./table.module.css";

export type TableHeaderProps = ComponentProps<"thead">;
export type TableBodyProps = ComponentProps<"tbody">;
export type TableFooterProps = ComponentProps<"tfoot">;
export type TableRowProps = ComponentProps<"tr">;
export type TableHeadProps = ComponentProps<"th"> & {
	/** Numbers: align to the end of the line (right in LTR, left in RTL). The shadcn way (`text-right`) works as well. */
	numeric?: boolean;
};
export type TableCellProps = ComponentProps<"td"> & {
	/** Numbers: align to the end of the line (right in LTR, left in RTL). The shadcn way (`text-right`) works as well. */
	numeric?: boolean;
};
export type TableCaptionProps = ComponentProps<"caption">;

function TableHeader({className, ...props}: TableHeaderProps) {
	return <thead data-slot="table-header" className={cn(styles.header, className)} {...props} />;
}

function TableBody({className, ...props}: TableBodyProps) {
	return <tbody data-slot="table-body" className={cn(styles.body, className)} {...props} />;
}

function TableFooter({className, ...props}: TableFooterProps) {
	return <tfoot data-slot="table-footer" className={cn(styles.footer, className)} {...props} />;
}

/** `data-state="selected"` marks the selected row: a soft plate and an ink bar at the start edge. */
function TableRow({className, ...props}: TableRowProps) {
	return <tr data-slot="table-row" className={cn(styles.row, className)} {...props} />;
}

/** A column header by default (`scope="col"`); pass `scope="row"` for the header of a row. */
function TableHead({className, numeric, scope = "col", ...props}: TableHeadProps) {
	return (
		<th
			data-slot="table-head"
			data-numeric={numeric ? "" : undefined}
			scope={scope}
			className={cn(styles.head, className)}
			{...props}
		/>
	);
}

function TableCell({className, numeric, ...props}: TableCellProps) {
	return (
		<td
			data-slot="table-cell"
			data-numeric={numeric ? "" : undefined}
			className={cn(styles.cell, className)}
			{...props}
		/>
	);
}

function TableCaption({className, ...props}: TableCaptionProps) {
	return <caption data-slot="table-caption" className={cn(styles.caption, className)} {...props} />;
}

export {TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption};

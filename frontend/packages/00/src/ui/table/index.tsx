/*
 * No "use client" here on purpose: this entry only re-exports. `Table` lives in `./table`, a client module (it watches
 * whether the table overflows its container); the other parts are plain markup in `./table-parts`.
 */
export {Table} from "./table";
export {
	TableBody,
	TableCaption,
	TableCell,
	TableFooter,
	TableHead,
	TableHeader,
	TableRow,
} from "./table-parts";
export type {TableProps} from "./table";
export type {
	TableHeaderProps,
	TableBodyProps,
	TableFooterProps,
	TableRowProps,
	TableHeadProps,
	TableCellProps,
	TableCaptionProps,
} from "./table-parts";

"use client";
import {useId, type ComponentProps} from "react";
import {ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon} from "lucide-react";
import type {RowData} from "@tanstack/react-table";
import {cn} from "../../utils";
import {Button} from "../button";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "../select";
import type {DataTableInstance} from "./features";
import {resolveLabels, type DataTableLabels} from "./labels";
import styles from "./data-table.module.css";

export type DataTablePaginationProps<TData extends RowData> = Omit<ComponentProps<"div">, "children"> & {
	table: DataTableInstance<TData>;
	/** Choices of "Строк на странице". The current size is added when it is not listed. Default 10, 20, 30, 40, 50. */
	pageSizeOptions?: number[];
	/** Show "Выбрано 2 из 25 строк" at the start. Default `true`. */
	showSelectedCount?: boolean;
	/** Show the page size select. Default `true`. */
	showPageSize?: boolean;
	/** Replaces texts and their Russian wording; see `DataTableLabels`. */
	labels?: Partial<DataTableLabels>;
};

const defaultPageSizes = [10, 20, 30, 40, 50];

/**
 * The footer of a data table: the number of selected rows, the page size select, "Страница 2 из 5" and four icon buttons
 * (first, previous, next, last) with Russian accessible names. Needs the table from `useTable` without a state selector
 * (`DataTable` renders it for you). In a right-to-left layout the arrows mirror.
 */
function DataTablePagination<TData extends RowData>({
	table,
	pageSizeOptions = defaultPageSizes,
	showSelectedCount = true,
	showPageSize = true,
	labels,
	className,
	...props
}: DataTablePaginationProps<TData>) {
	const text = resolveLabels(labels);
	const labelId = useId();
	const {pageIndex, pageSize} = table.state.pagination;
	const pageCount = Math.max(1, table.getPageCount());
	const sizes = Array.from(new Set([...pageSizeOptions, pageSize])).sort((a, b) => a - b);
	const selected = table.getFilteredSelectedRowModel().rows.length;
	const total = table.getFilteredRowModel().rows.length;
	return (
		<div
			data-slot="data-table-pagination"
			role="group"
			aria-label={text.pagination}
			className={cn(styles.pagination, className)}
			{...props}
		>
			{showSelectedCount ? (
				<p className={styles.selectedCount} role="status">
					{text.selectedRows(selected, total)}
				</p>
			) : (
				<span className={styles.selectedCount} />
			)}
			<div className={styles.pager}>
				{showPageSize ? (
					<div className={styles.pageSize}>
						<span id={labelId} className={styles.pageSizeLabel}>
							{text.rowsPerPage}
						</span>
						<Select
							items={sizes.map(size => ({value: String(size), label: String(size)}))}
							value={String(pageSize)}
							onValueChange={value => table.setPageSize(Number(value))}
						>
							<SelectTrigger size="sm" aria-labelledby={labelId} className={styles.pageSizeSelect}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent align="end" alignItemWithTrigger={false}>
								{sizes.map(size => (
									<SelectItem key={size} value={String(size)}>
										{size}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				) : null}
				<p className={styles.pageOf} aria-live="polite">
					{text.pageOf(pageIndex + 1, pageCount)}
				</p>
				<div className={styles.steps}>
					<Button
						variant="outline"
						size="icon-sm"
						aria-label={text.firstPage}
						disabled={!table.getCanPreviousPage()}
						onClick={() => table.firstPage()}
					>
						<ChevronsLeftIcon className={styles.flip} strokeWidth={1.5} aria-hidden="true" />
					</Button>
					<Button
						variant="outline"
						size="icon-sm"
						aria-label={text.previousPage}
						disabled={!table.getCanPreviousPage()}
						onClick={() => table.previousPage()}
					>
						<ChevronLeftIcon className={styles.flip} strokeWidth={1.5} aria-hidden="true" />
					</Button>
					<Button
						variant="outline"
						size="icon-sm"
						aria-label={text.nextPage}
						disabled={!table.getCanNextPage()}
						onClick={() => table.nextPage()}
					>
						<ChevronRightIcon className={styles.flip} strokeWidth={1.5} aria-hidden="true" />
					</Button>
					<Button
						variant="outline"
						size="icon-sm"
						aria-label={text.lastPage}
						disabled={!table.getCanNextPage()}
						onClick={() => table.lastPage()}
					>
						<ChevronsRightIcon className={styles.flip} strokeWidth={1.5} aria-hidden="true" />
					</Button>
				</div>
			</div>
		</div>
	);
}

export {DataTablePagination};

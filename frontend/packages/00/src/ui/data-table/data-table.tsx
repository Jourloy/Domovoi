"use client";
import {useId, useState, type ComponentProps, type ReactNode} from "react";
import {
	useTable,
	type ColumnFiltersState,
	type ColumnVisibilityState,
	type OnChangeFn,
	type PaginationState,
	type RowData,
	type RowSelectionState,
	type SortingState,
} from "@tanstack/react-table";
import {cn} from "../../utils";
import {Input} from "../input";
import {Skeleton} from "../skeleton";
import {Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow} from "../table";
import {dataTableFeatures, type DataTableColumnDef, type DataTableInstance} from "./features";
import {getAriaSort} from "./column-header";
import {resolveLabels, type DataTableLabels} from "./labels";
import {DataTablePagination} from "./pagination";
import {DataTableViewOptions} from "./view-options";
import styles from "./data-table.module.css";

type InitialState = {
	sorting?: SortingState;
	columnFilters?: ColumnFiltersState;
	columnVisibility?: ColumnVisibilityState;
	rowSelection?: RowSelectionState;
	pagination?: Partial<PaginationState>;
};

export type DataTableEmpty = ReactNode | ((state: {filtered: boolean}) => ReactNode);

export type DataTableProps<TData extends RowData> = Omit<ComponentProps<"div">, "children"> & {
	columns: DataTableColumnDef<TData>[];
	data: TData[];
	/**
	 * Controls after the search field and before "Столбцы": faceted filters, buttons. A function gets the table.
	 */
	toolbar?: ReactNode | ((table: DataTableInstance<TData>) => ReactNode);
	/** Id of the column the search field filters (text, case-insensitive). Without it there is no search field. */
	filterColumn?: string;
	/** Placeholder of the search field. */
	filterPlaceholder?: string;
	/** Show the "Столбцы" menu. Default `true`; it is empty (and hidden) when no column can be hidden. */
	viewOptions?: boolean;
	/** What an empty table shows in its one row (no data, or nothing matches). A function tells which of the two. */
	empty?: DataTableEmpty;
	/** Show skeleton rows instead of data and mark the table `aria-busy`. */
	loading?: boolean;
	/** How many skeleton rows to draw while `loading`. Default: the page size, at most 10. */
	loadingRows?: number;
	/** Page by page. Default `true`. */
	pagination?: boolean;
	/** Choices of the page size select. Default 10, 20, 30, 40, 50. */
	pageSizeOptions?: number[];
	/** Accessible name of the table (it also names the scroll region while the table overflows). */
	label?: string;
	/** Visible caption under the table. */
	caption?: ReactNode;
	/** Id of a row, for selection that survives sorting and paging. Default: the index in `data`. */
	getRowId?: (row: TData, index: number) => string;
	/** Starting state of every slice for an uncontrolled table. */
	initialState?: InitialState;
	/** Controlled slices: pass the value and the change handler (`onSortingChange={setSorting}` works). */
	sorting?: SortingState;
	onSortingChange?: OnChangeFn<SortingState>;
	columnFilters?: ColumnFiltersState;
	onColumnFiltersChange?: OnChangeFn<ColumnFiltersState>;
	columnVisibility?: ColumnVisibilityState;
	onColumnVisibilityChange?: OnChangeFn<ColumnVisibilityState>;
	rowSelection?: RowSelectionState;
	onRowSelectionChange?: OnChangeFn<RowSelectionState>;
	paginationState?: PaginationState;
	onPaginationChange?: OnChangeFn<PaginationState>;
	/** Replaces texts and their Russian wording; see `DataTableLabels`. */
	labels?: Partial<DataTableLabels>;
	/** Class of the `<table>`; `className` goes to the root. */
	tableClassName?: string;
};

/**
 * Keeps one slice of table state: controlled when the parent passes the value, otherwise held here. The change handler
 * the table calls gets the updater (a value or a function), like a `useState` setter, and so does the parent's.
 */
function useSlice<T>(controlled: T | undefined, initial: T, onChange: OnChangeFn<T> | undefined) {
	const [own, setOwn] = useState<T>(initial);
	const handler: OnChangeFn<T> = updater => {
		if (controlled === undefined) setOwn(updater);
		onChange?.(updater);
	};
	return [controlled === undefined ? own : controlled, handler] as const;
}

const defaultPageSize = 10;
/** Without pagination the table shows every row: an infinite page size makes the paginated row model return them all. */
const unpaged: PaginationState = {pageIndex: 0, pageSize: Number.POSITIVE_INFINITY};

/**
 * A data table on TanStack Table 9 and `Table`: sorting, search, column filters, column visibility, row selection and
 * pagination, in a frame with a thin outline. Columns are `DataTableColumnDef`s, usually built with
 * `createDataTableColumnHelper`, `DataTableColumnHeader` and `createDataTableSelectColumn`. Sorted headers carry
 * `aria-sort`; a column with `meta.align = "end"` right-aligns header and cells. The table is a client component, so
 * its columns come from a client module.
 */
function DataTable<TData extends RowData>({
	columns,
	data,
	toolbar,
	filterColumn,
	filterPlaceholder,
	viewOptions = true,
	empty,
	loading = false,
	loadingRows,
	pagination = true,
	pageSizeOptions,
	label,
	caption,
	getRowId,
	initialState,
	sorting: sortingProp,
	onSortingChange,
	columnFilters: columnFiltersProp,
	onColumnFiltersChange,
	columnVisibility: columnVisibilityProp,
	onColumnVisibilityChange,
	rowSelection: rowSelectionProp,
	onRowSelectionChange,
	paginationState: paginationProp,
	onPaginationChange,
	labels,
	tableClassName,
	className,
	...props
}: DataTableProps<TData>) {
	const text = resolveLabels(labels);
	const searchId = useId();
	const [sorting, setSorting] = useSlice<SortingState>(sortingProp, initialState?.sorting ?? [], onSortingChange);
	const [columnFilters, setColumnFilters] = useSlice<ColumnFiltersState>(
		columnFiltersProp,
		initialState?.columnFilters ?? [],
		onColumnFiltersChange
	);
	const [columnVisibility, setColumnVisibility] = useSlice<ColumnVisibilityState>(
		columnVisibilityProp,
		initialState?.columnVisibility ?? {},
		onColumnVisibilityChange
	);
	const [rowSelection, setRowSelection] = useSlice<RowSelectionState>(
		rowSelectionProp,
		initialState?.rowSelection ?? {},
		onRowSelectionChange
	);
	const [paginationValue, setPagination] = useSlice<PaginationState>(
		paginationProp,
		{pageIndex: initialState?.pagination?.pageIndex ?? 0, pageSize: initialState?.pagination?.pageSize ?? defaultPageSize},
		onPaginationChange
	);

	const table = useTable({
		features: dataTableFeatures,
		data,
		columns,
		getRowId,
		onSortingChange: setSorting,
		onColumnFiltersChange: setColumnFilters,
		onColumnVisibilityChange: setColumnVisibility,
		onRowSelectionChange: setRowSelection,
		onPaginationChange: setPagination,
		state: {
			sorting,
			columnFilters,
			columnVisibility,
			rowSelection,
			pagination: pagination ? paginationValue : unpaged,
		},
	});

	const filter = filterColumn ? table.getColumn(filterColumn) : undefined;
	const visibleColumns = table.getVisibleLeafColumns();
	const rows = table.getRowModel().rows;
	const filtered = table.getPrePaginatedRowModel().rows.length === 0 && data.length > 0;
	const hasSelectColumn = columns.some(column => column.id === "select");
	const skeletonRows = Math.min(10, loadingRows ?? table.state.pagination.pageSize);
	const emptyContent = typeof empty === "function" ? empty({filtered}) : empty;
	const hasHideable = table.getAllColumns().some(column => column.getCanHide());
	const hasToolbar = Boolean(filter) || Boolean(toolbar) || (viewOptions && hasHideable);

	return (
		<div data-slot="data-table" className={cn(styles.root, className)} {...props}>
			{hasToolbar ? (
				<div data-slot="data-table-toolbar" className={styles.toolbar}>
					{filter ? (
						<Input
							id={searchId}
							type="search"
							className={styles.search}
							placeholder={filterPlaceholder ?? text.filterPlaceholder}
							aria-label={text.filter}
							value={(filter.getFilterValue() as string | undefined) ?? ""}
							onChange={event => filter.setFilterValue(event.target.value)}
						/>
					) : null}
					{typeof toolbar === "function" ? toolbar(table) : toolbar}
					{viewOptions && hasHideable ? (
						<span className={styles.toolbarEnd}>
							<DataTableViewOptions table={table} labels={labels} />
						</span>
					) : null}
				</div>
			) : null}
			<div data-slot="data-table-frame" className={styles.frame}>
				<Table aria-label={label} aria-busy={loading || undefined} className={tableClassName}>
					{caption ? <TableCaption>{caption}</TableCaption> : null}
					<TableHeader>
						{table.getHeaderGroups().map(headerGroup => (
							<TableRow key={headerGroup.id}>
								{headerGroup.headers.map(header => {
									return (
										<TableHead
											key={header.id}
											colSpan={header.colSpan}
											numeric={header.column.columnDef.meta?.align === "end"}
											aria-sort={getAriaSort(header.column)}
										>
											{header.isPlaceholder ? null : <table.FlexRender header={header} />}
										</TableHead>
									);
								})}
							</TableRow>
						))}
					</TableHeader>
					<TableBody>
						{loading ? (
							Array.from({length: skeletonRows}, (_, index) => (
								<TableRow key={index} data-slot="data-table-skeleton-row" className={styles.passiveRow}>
									{visibleColumns.map(column => (
										<TableCell key={column.id} numeric={column.columnDef.meta?.align === "end"}>
											<Skeleton className={styles.skeleton} />
										</TableCell>
									))}
								</TableRow>
							))
						) : rows.length ? (
							rows.map(row => (
								<TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
									{row.getVisibleCells().map(cell => (
										<TableCell key={cell.id} numeric={cell.column.columnDef.meta?.align === "end"}>
											<table.FlexRender cell={cell} />
										</TableCell>
									))}
								</TableRow>
							))
						) : (
							<TableRow data-slot="data-table-empty" className={styles.passiveRow}>
								<TableCell colSpan={Math.max(1, visibleColumns.length)} className={styles.empty}>
									{emptyContent ?? text.noResults}
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
				{loading ? (
					<span className={styles.srOnly} role="status">
						{text.loading}
					</span>
				) : null}
			</div>
			{pagination ? (
				<DataTablePagination
					table={table}
					pageSizeOptions={pageSizeOptions}
					showSelectedCount={hasSelectColumn}
					labels={labels}
				/>
			) : null}
		</div>
	);
}

export {DataTable};

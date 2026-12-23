/*
 * No "use client": plain objects and types from table-core, no React. A Server Component may import them (the column
 * definitions themselves usually live in a client module, because their cells are functions).
 */
import {
	columnFacetingFeature,
	columnFilteringFeature,
	columnVisibilityFeature,
	constructFilterFn,
	createColumnHelper,
	createFacetedRowModel,
	createFacetedUniqueValues,
	createFilteredRowModel,
	createPaginatedRowModel,
	createSortedRowModel,
	filterFn_equals,
	filterFn_includesString,
	rowPaginationFeature,
	rowSelectionFeature,
	rowSortingFeature,
	sortFn_alphanumeric,
	sortFn_basic,
	sortFn_datetime,
	sortFn_text,
	tableFeatures,
	type ColumnDef,
	type ReactTable,
	type RowData,
} from "@tanstack/react-table";

/**
 * Per-column settings that `DataTable` and its parts read from `columnDef.meta`:
 * - `align: "end"` right-aligns the column (numbers, money), in the header and in the cells;
 * - `label` is the name of the column in the view-options menu and in the sort menu, when the header is not a string.
 */
export type DataTableColumnMeta = {
	align?: "start" | "end";
	label?: string;
};

/**
 * Keeps the rows whose value is one of the listed values (the filter of the faceted filter: "status is one of ...").
 * Registered under the key `inValues`; an empty list removes the filter.
 */
export const filterFn_inValues = constructFilterFn({
	filter: (dataValue, filterValue) => Array.isArray(filterValue) && filterValue.includes(dataValue),
	autoRemove: filterValue => !Array.isArray(filterValue) || filterValue.length === 0,
});

/**
 * The features of the table: sorting, column filters (text search and "one of" lists), faceted counts, column
 * visibility, row selection, pagination. In TanStack Table 9 a table lists what it uses; anything not listed is
 * left out of the bundle. Filter keys: `includesString`, `equals`, `inValues`. Sort keys: `alphanumeric`, `text`,
 * `basic`, `datetime`.
 */
export const dataTableFeatures = tableFeatures({
	columnFacetingFeature,
	columnFilteringFeature,
	columnVisibilityFeature,
	rowPaginationFeature,
	rowSelectionFeature,
	rowSortingFeature,
	facetedRowModel: createFacetedRowModel(),
	facetedUniqueValues: createFacetedUniqueValues(),
	filteredRowModel: createFilteredRowModel(),
	paginatedRowModel: createPaginatedRowModel(),
	sortedRowModel: createSortedRowModel(),
	filterFns: {
		includesString: filterFn_includesString,
		equals: filterFn_equals,
		inValues: filterFn_inValues,
	},
	sortFns: {
		alphanumeric: sortFn_alphanumeric,
		text: sortFn_text,
		basic: sortFn_basic,
		datetime: sortFn_datetime,
	},
	columnMeta: {} as DataTableColumnMeta,
});

/** First type argument of `ColumnDef`, `Column`, `Row`, `Table` and `Header` for a table built on `dataTableFeatures`. */
export type DataTableFeatures = typeof dataTableFeatures;

/** A column of a `DataTable`. `TValue` is `any` so that columns of different value types sit in one array. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DataTableColumnDef<TData extends RowData, TValue = any> = ColumnDef<DataTableFeatures, TData, TValue>;

/**
 * The table instance that `useTable` returns for `dataTableFeatures` (without a state selector): what
 * `DataTablePagination`, `DataTableViewOptions` and the toolbar slot take.
 */
export type DataTableInstance<TData extends RowData> = ReactTable<DataTableFeatures, TData>;

/** `createColumnHelper` already bound to `dataTableFeatures`: `const helper = createDataTableColumnHelper<Payment>()`. */
export function createDataTableColumnHelper<TData extends RowData>() {
	return createColumnHelper<DataTableFeatures, TData>();
}

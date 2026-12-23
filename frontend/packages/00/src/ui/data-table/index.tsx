/*
 * No "use client" here on purpose: this entry only re-exports. The interactive parts carry the directive in their own
 * files (they use hooks and event handlers); the features, labels and types are plain modules.
 *
 * `@tanstack/react-table` 9 is installed only inside @jourloy/00, so everything a consumer needs from it is re-exported
 * here: the app writes `import {createDataTableColumnHelper, type SortingState} from "@jourloy/00/ui/data-table"`.
 * The list is explicit on purpose: `Table` of TanStack is a type that would clash with the `Table` component of
 * `@jourloy/00/ui/table` in the barrel, so it is exported as `TanStackTable`.
 */
export {DataTable} from "./data-table";
export type {DataTableProps, DataTableEmpty} from "./data-table";
export {DataTableColumnHeader, getAriaSort} from "./column-header";
export type {DataTableColumnHeaderProps} from "./column-header";
export {DataTablePagination} from "./pagination";
export type {DataTablePaginationProps} from "./pagination";
export {DataTableViewOptions, getColumnLabel} from "./view-options";
export type {DataTableViewOptionsProps} from "./view-options";
export {DataTableFacetedFilter} from "./faceted-filter";
export type {DataTableFacetedFilterProps, DataTableFacetedFilterOption} from "./faceted-filter";
export {createDataTableSelectColumn} from "./select-column";
export {
	dataTableFeatures,
	createDataTableColumnHelper,
	filterFn_inValues,
} from "./features";
export type {
	DataTableColumnDef,
	DataTableColumnMeta,
	DataTableFeatures,
	DataTableInstance,
} from "./features";
export {defaultDataTableLabels, resolveLabels as resolveDataTableLabels} from "./labels";
export type {DataTableLabels} from "./labels";

// ---- TanStack Table 9: what a consumer needs to define columns and to build a table of its own ----
export {
	FlexRender,
	flexRender,
	useTable,
	createColumnHelper,
	tableFeatures,
	tableOptions,
	constructFilterFn,
	constructSortFn,
	functionalUpdate,
	columnFacetingFeature,
	columnFilteringFeature,
	columnVisibilityFeature,
	globalFilteringFeature,
	rowPaginationFeature,
	rowSelectionFeature,
	rowSortingFeature,
	createFacetedRowModel,
	createFacetedUniqueValues,
	createFacetedMinMaxValues,
	createFilteredRowModel,
	createPaginatedRowModel,
	createSortedRowModel,
	filterFn_arrIncludesSome,
	filterFn_equals,
	filterFn_includesString,
	filterFn_inNumberRange,
	sortFn_alphanumeric,
	sortFn_basic,
	sortFn_datetime,
	sortFn_text,
} from "@tanstack/react-table";
export type {
	Table as TanStackTable,
	ReactTable,
	Column,
	ColumnDef,
	ColumnFilter,
	ColumnFiltersState,
	ColumnSort,
	ColumnVisibilityState,
	Cell,
	CellContext,
	FilterFn,
	Header,
	HeaderContext,
	HeaderGroup,
	OnChangeFn,
	PaginationState,
	Row,
	RowData,
	RowSelectionState,
	SortDirection,
	SortFn,
	SortingState,
	TableFeatures,
	TableOptions,
	TableState,
	Updater,
} from "@tanstack/react-table";

"use client";
import type {RowData} from "@tanstack/react-table";
import {Checkbox} from "../checkbox";
import type {DataTableColumnDef} from "./features";
import {resolveLabels, type DataTableLabels} from "./labels";

/**
 * The column of selection checkboxes (id `select`): the header box selects every row of the page, shows the dash while
 * only some are selected. It cannot be sorted or hidden. `DataTable` shows "Выбрано N из M" when a column with this id
 * exists. Call it from a client module, as every column definition (its cells are functions).
 */
export function createDataTableSelectColumn<TData extends RowData>(
	labels?: Partial<Pick<DataTableLabels, "selectAll" | "selectRow">>
): DataTableColumnDef<TData, unknown> {
	const text = resolveLabels(labels);
	return {
		id: "select",
		header: ({table}) => (
			<Checkbox
				checked={table.getIsAllPageRowsSelected()}
				indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()}
				onCheckedChange={value => table.toggleAllPageRowsSelected(!!value)}
				aria-label={text.selectAll}
			/>
		),
		cell: ({row}) => (
			<Checkbox
				checked={row.getIsSelected()}
				disabled={!row.getCanSelect()}
				onCheckedChange={value => row.toggleSelected(!!value)}
				aria-label={text.selectRow}
			/>
		),
		enableSorting: false,
		enableHiding: false,
	};
}

/*
 * No "use client": strings and small pure functions. Russian is the default; every text of the table parts can be
 * replaced through the `labels` prop of `DataTable`, `DataTablePagination`, `DataTableColumnHeader` and the others.
 */

/** Texts of the data table parts. Functions take the numbers and return a ready phrase. */
export type DataTableLabels = {
	/** Row of an empty table (no data or nothing found), when no `empty` slot is given. */
	noResults: string;
	/** Hidden status text while the rows are loading. */
	loading: string;
	/** Accessible name of the search field of the toolbar. */
	filter: string;
	/** Placeholder of the search field. */
	filterPlaceholder: string;
	/** View options: button and menu title. */
	columns: string;
	toggleColumns: string;
	/** Selection checkboxes. */
	selectAll: string;
	selectRow: string;
	/** Column header menu. */
	sortAscending: string;
	sortDescending: string;
	resetSorting: string;
	hideColumn: string;
	/** Accessible name of the sort button: "Сортировка: Сумма, по возрастанию". */
	sortBy: (title: string, direction: false | "asc" | "desc") => string;
	/** Faceted filter. */
	resetFilter: string;
	filtered: (count: number) => string;
	/** Pagination. */
	selectedRows: (selected: number, total: number) => string;
	rowsPerPage: string;
	pageOf: (page: number, pages: number) => string;
	firstPage: string;
	previousPage: string;
	nextPage: string;
	lastPage: string;
	/** Accessible name of the pagination block. */
	pagination: string;
};

const rules = new Intl.PluralRules("ru-RU");
const nbsp = " ";

/** "строки" after 1, 21, 31; "строк" otherwise: the genitive that follows "из". */
function rowsGenitive(total: number) {
	return rules.select(total) === "one" ? "строки" : "строк";
}

export const defaultDataTableLabels: DataTableLabels = {
	noResults: "Ничего не найдено",
	loading: "Загрузка данных",
	filter: "Поиск по таблице",
	filterPlaceholder: "Поиск",
	columns: "Столбцы",
	toggleColumns: "Показать столбцы",
	selectAll: "Выбрать все строки на странице",
	selectRow: "Выбрать строку",
	sortAscending: "По возрастанию",
	sortDescending: "По убыванию",
	resetSorting: "Сбросить сортировку",
	hideColumn: "Скрыть столбец",
	sortBy: (title, direction) =>
		`Сортировка: ${title}${direction === "asc" ? ", по возрастанию" : direction === "desc" ? ", по убыванию" : ""}`,
	resetFilter: "Сбросить фильтр",
	filtered: count => `Выбрано${nbsp}${count}`,
	selectedRows: (selected, total) => `Выбрано${nbsp}${selected}${nbsp}из${nbsp}${total}${nbsp}${rowsGenitive(total)}`,
	rowsPerPage: "Строк на странице",
	pageOf: (page, pages) => `Страница${nbsp}${page}${nbsp}из${nbsp}${pages}`,
	firstPage: "На первую страницу",
	previousPage: "На предыдущую страницу",
	nextPage: "На следующую страницу",
	lastPage: "На последнюю страницу",
	pagination: "Постраничная навигация таблицы",
};

/** Defaults with the given overrides on top. */
export function resolveLabels(labels?: Partial<DataTableLabels>): DataTableLabels {
	return labels ? {...defaultDataTableLabels, ...labels} : defaultDataTableLabels;
}

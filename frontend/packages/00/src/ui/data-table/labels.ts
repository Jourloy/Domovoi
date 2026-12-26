/*
 * No "use client": strings and small pure functions. The texts follow the current language (`locale.ts`); every text of the table parts can be
 * replaced through the `labels` prop of `DataTable`, `DataTablePagination`, `DataTableColumnHeader` and the others.
 */
import {intlLocale, uiText} from "../../locale";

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

/** "строки" after 1, 21, 31; "строк" otherwise: the genitive that follows "из". */
function isSingular(total: number) {
	return new Intl.PluralRules(intlLocale()).select(total) === "one";
}

export function defaultDataTableLabels(): DataTableLabels {
	return {
		noResults: uiText("Ничего не найдено"),
		loading: uiText("Загрузка данных"),
		filter: uiText("Поиск по таблице"),
		filterPlaceholder: uiText("Поиск"),
		columns: uiText("Столбцы"),
		toggleColumns: uiText("Показать столбцы"),
		selectAll: uiText("Выбрать все строки на странице"),
		selectRow: uiText("Выбрать строку"),
		sortAscending: uiText("По возрастанию"),
		sortDescending: uiText("По убыванию"),
		resetSorting: uiText("Сбросить сортировку"),
		hideColumn: uiText("Скрыть столбец"),
		resetFilter: uiText("Сбросить фильтр"),
		rowsPerPage: uiText("Строк на странице"),
		firstPage: uiText("На первую страницу"),
		previousPage: uiText("На предыдущую страницу"),
		nextPage: uiText("На следующую страницу"),
		lastPage: uiText("На последнюю страницу"),
		pagination: uiText("Постраничная навигация таблицы"),
		sortBy: (title, direction) =>
			direction === "asc"
				? uiText("Сортировка: {title}, по возрастанию", {title})
				: direction === "desc"
					? uiText("Сортировка: {title}, по убыванию", {title})
					: uiText("Сортировка: {title}", {title}),
		filtered: count => uiText("Выбрано\u00a0{count}", {count}),
		selectedRows: (selected, total) =>
			isSingular(total)
				? uiText("Выбрано\u00a0{selected}\u00a0из\u00a0{total}\u00a0строки", {selected, total})
				: uiText("Выбрано\u00a0{selected}\u00a0из\u00a0{total}\u00a0строк", {selected, total}),
		pageOf: (page, pages) => uiText("Страница\u00a0{page}\u00a0из\u00a0{pages}", {page, pages}),
	};
}

/** Defaults with the given overrides on top. */
export function resolveLabels(labels?: Partial<DataTableLabels>): DataTableLabels {
	return {...defaultDataTableLabels(), ...labels};
}

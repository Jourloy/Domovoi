/*
 * Data only, no React and no CSS: the tests of the showcase import this file in Node, and the catalog page lists the recipes from it.
 * The CSS of every recipe (the `[data-recipe]` rules in bento-grid.module.css) is written from this table: change both together.
 */

/** Footprint of a cell in columns and rows at the widest container: `2x1` is two columns wide and one row tall. */
export type BentoSize = "1x1" | "2x1" | "1x2" | "2x2" | "3x1" | "3x2" | "full";

/** Number of columns of the grid at the widest container (the middle size has 2, or 3 for six columns; the narrow one has 1). */
export type BentoColumns = 2 | 3 | 4 | 6;

/**
 * Columns and rows each size preset takes at the widest container. `full` is the whole row whatever the number of columns:
 * the span is clamped to the columns the container has (`min(span, columns)`).
 */
export const bentoSizes = {
	"1x1": [1, 1],
	"2x1": [2, 1],
	"1x2": [1, 2],
	"2x2": [2, 2],
	"3x1": [3, 1],
	"3x2": [3, 2],
	full: [6, 1],
} as const satisfies Record<BentoSize, readonly [number, number]>;

/**
 * Compositions that tile without a hole at the widest container, at the middle one (a span becomes `min(span, 2)`) and at the
 * narrow one (one column). The cells go in the DOM order, and that order is also the reading order. A recipe is for exactly this
 * number of cells: with fewer or more the last row can stay unfinished.
 */
export const bentoRecipes = {
	/** The dominant cell on the left; on the right a wide cell above two small ones. */
	"feature-three": {columns: 4, sizes: ["2x2", "2x1", "1x1", "1x1"]},
	/** The dominant cell on the left, four equal cells in a square on the right. */
	"feature-four": {columns: 4, sizes: ["2x2", "1x1", "1x1", "1x1", "1x1"]},
	/** A full-width headline cell; under it the dominant cell with two small cells and a wide one beside it. */
	"banner-top": {columns: 4, sizes: ["full", "2x2", "1x1", "1x1", "2x1"]},
	/** The dominant cell with a small and a tall cell beside it; two wide cells under them. */
	"feature-rail": {columns: 4, sizes: ["2x2", "1x1", "1x2", "1x1", "2x1", "2x1"]},
	/** A large cell of three columns with a column of two beside it, then a row of two small cells and a wide one. */
	"feature-wide": {columns: 4, sizes: ["3x2", "1x1", "1x1", "1x1", "1x1", "2x1"]},
	/** Steps: a wide cell and a small one, the same mirrored, then a full-width cell. */
	stagger: {columns: 4, sizes: ["3x1", "1x1", "1x1", "3x1", "full"]},
	/** A row of figures; under it two tall cells and a large one: for an overview screen. */
	overview: {columns: 4, sizes: ["2x1", "1x1", "1x1", "1x2", "1x2", "2x2"]},
	/** Three columns: the dominant cell, two small ones next to it and a full row. */
	"trio-feature": {columns: 3, sizes: ["2x2", "1x1", "1x1", "3x1"]},
	/** Three columns: a large cell, a wide cell with a small one, then a small cell with a wide one. */
	"trio-wide": {columns: 3, sizes: ["3x2", "2x1", "1x1", "1x1", "2x1"]},
	/** Three columns: cells wind around the dominant one. */
	"trio-pinwheel": {columns: 3, sizes: ["2x2", "1x2", "1x2", "2x1", "2x1"]},
	/** Two columns: the dominant cell takes the whole width, two small ones under it and a wide one. */
	"duo-stack": {columns: 2, sizes: ["2x2", "1x1", "1x1", "2x1"]},
	/** Two columns: a tall cell with two small ones beside it and a wide one under them. */
	"duo-tall": {columns: 2, sizes: ["1x2", "1x1", "1x1", "2x1"]},
} as const satisfies Record<string, {columns: BentoColumns; sizes: readonly BentoSize[]}>;

export type BentoRecipe = keyof typeof bentoRecipes;

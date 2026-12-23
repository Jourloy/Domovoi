import type {TokenCell} from "./api";

/** The map of tokens: a rectangle a project, kinds of work inside, each as large as what it took. */

export type Rect = {x: number; y: number; width: number; height: number};
export type Placed<T> = T & Rect;

/**
 * Fills the rectangle with items as large as their tokens, in shapes close to squares: the items, the largest first, go
 * in rows along the shorter side, and a row ends when one more item would make its shapes worse.
 */
export function treemap<T extends {tokens: number}>(items: T[], rect: Rect): Placed<T>[] {
	const total = items.reduce((sum, item) => sum + item.tokens, 0);
	if (!total || rect.width <= 0 || rect.height <= 0) return [];
	const scale = (rect.width * rect.height) / total;
	const placed: Placed<T>[] = [];
	let {x, y, width, height} = rect;
	const left = [...items].sort((a, b) => b.tokens - a.tokens);
	while (left.length) {
		const side = Math.min(width, height);
		/** How far from a square the worst shape of a row is. */
		const worst = (row: T[]) => {
			const depth = (row.reduce((sum, item) => sum + item.tokens, 0) * scale) / side;
			return Math.max(
				...row.map(item => {
					const length = (item.tokens * scale) / depth;
					return Math.max(length / depth, depth / length);
				})
			);
		};
		let size = 1;
		while (size < left.length && worst(left.slice(0, size + 1)) <= worst(left.slice(0, size))) size++;
		const row = left.splice(0, size);
		const depth = (row.reduce((sum, item) => sum + item.tokens, 0) * scale) / side;
		let offset = 0;
		for (const item of row) {
			const length = (item.tokens * scale) / depth;
			placed.push(
				width >= height
					? {...item, x, y: y + offset, width: depth, height: length}
					: {...item, x: x + offset, y, width: length, height: depth}
			);
			offset += length;
		}
		if (width >= height) {
			x += depth;
			width -= depth;
		} else {
			y += depth;
			height -= depth;
		}
	}
	return placed;
}

/** The name of a project takes the top of its rectangle, where there is room for it. */
export const HEADER = 28;
const named = ({width, height}: Rect) => width >= 72 && height >= HEADER * 2;

export type ProjectArea = Placed<{id: string; name: string | null; tokens: number}> & {
	named: boolean;
	cells: Placed<TokenCell>[];
};

export function tokenMap(cells: TokenCell[], width: number, height: number): ProjectArea[] {
	const projects = new Map<string, {id: string; name: string | null; tokens: number; list: TokenCell[]}>();
	for (const cell of cells) {
		const id = cell.projectId ?? "";
		const project = projects.get(id) ?? {id, name: cell.project, tokens: 0, list: []};
		projects.set(id, project);
		project.tokens += cell.tokens;
		project.list.push(cell);
	}
	return treemap([...projects.values()], {x: 0, y: 0, width, height}).map(({list, ...area}) => {
		const header = named(area) ? HEADER : 0;
		return {
			...area,
			named: header > 0,
			cells: treemap(list, {x: 0, y: header, width: area.width, height: area.height - header}),
		};
	});
}

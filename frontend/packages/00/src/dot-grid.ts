export type Dot = {x: number; y: number; r: number};

/** Whole circles, centered inside a rectangle. Small rectangles get smaller dots. */
export function dotGrid(width: number, height: number, spacing: number, radius: number): Dot[] {
	if (width <= 0 || height <= 0) return [];
	const r = Math.min(radius, width / 2, height / 2);
	const columns = Math.max(1, Math.floor((width - 2 * r) / spacing) + 1);
	const rows = Math.max(1, Math.floor((height - 2 * r) / spacing) + 1);
	const left = (width - (columns - 1) * spacing) / 2;
	const top = (height - (rows - 1) * spacing) / 2;
	return Array.from({length: columns * rows}, (_, i) => ({
		x: left + (i % columns) * spacing,
		y: top + Math.floor(i / columns) * spacing,
		r,
	}));
}

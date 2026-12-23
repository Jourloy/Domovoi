/*
 * People as pixel portraits (00.md §9.1): everyone has the same face, while hair, skin and clothes follow from the id,
 * so a person looks the same on every screen and keeps the look after a new name.
 * f is skin, h hair, s clothes, d their dark detail.
 */

export const face = [
	"................",
	"................",
	".....ffffff.....",
	"....ffffffff....",
	"...ffffffffff...",
	"...ffffffffff...",
	"...ffffffffff...",
	"...ffffffffff...",
	"...ffffffffff...",
	"...ffffffffff...",
	"...ffffffffff...",
	"....ffffffff....",
	"......ffff......",
	"................",
	"................",
	"................",
];
export const shoulders = [
	...Array<string>(12).fill("................"),
	"......ffff......",
	"....sssffsss....",
	"..ssssssssssss..",
	"..ssssssssssss..",
];

/** From the top row down; what is below the last row is bare. */
export const hairstyles = [
	// Short
	[
		"................",
		".....hhhhhh.....",
		"....hhhhhhhh....",
		"...hhhhhhhhhh...",
		"...hhhhhhhhhh...",
		"...hh......hh...",
		"...h........h...",
	],
	// Parted on the side
	[
		"................",
		".....hhhhhh.....",
		"....hhhhhhhh....",
		"...hhhhhhhhhh...",
		"...hhhhhhhhhh...",
		"...hhhhhh...h...",
		"...hhh......h...",
	],
	// Down to the shoulders
	[
		"................",
		".....hhhhhh.....",
		"...hhhhhhhhhh...",
		"..hhhhhhhhhhhh..",
		"..hhhhhhhhhhhh..",
		"..hhhh....hhhh..",
		"..h..........h..",
		"..h..........h..",
		"..h..........h..",
		"..h..........h..",
		"..hh........hh..",
		"..hh........hh..",
		"..hh........hh..",
	],
	// A bun
	[
		"......hhhh......",
		"......hhhh......",
		".....hhhhhh.....",
		"...hhhhhhhhhh...",
		"...hhhh..hhhh...",
		"...h........h...",
	],
	// Curls
	[
		".....h.hh.h.....",
		"...hhhhhhhhhh...",
		"..hhhhhhhhhhhh..",
		".hhhhhhhhhhhhhh.",
		".hhhhhhhhhhhhhh.",
		".hhhh......hhhh.",
		".hh..........hh.",
		".hh..........hh.",
		"..h..........h..",
	],
	// A hat
	[
		".......ss.......",
		".....ssssss.....",
		"....ssssssss....",
		"...ssssssssss...",
		"..dddddddddddd..",
		"...h........h...",
		"...h........h...",
	],
	// Sticking up
	[
		".....h..h..h....",
		"....hhh.hh.hh...",
		"...hhhhhhhhhh...",
		"...hhhhhhhhhh...",
		"...hhhhhhhhhh...",
		"...h..hh..h.h...",
	],
	// Cropped
	[
		"................",
		"................",
		".....hhhhhh.....",
		"....hhhhhhhh....",
		"...hh......hh...",
		"...h........h...",
	],
];

/** Skin, its blush and the hair that stands out against it. */
export const skins = [
	{f: "#ffdfc6", c: "#f0a796", hair: ["#1f1c22", "#5a3a28", "#8a4b22", "#c65a2a", "#d9a03a"]},
	{f: "#f6cfb0", c: "#e89c86", hair: ["#1f1c22", "#3a2a22", "#8a4b22", "#c65a2a", "#c98a24"]},
	{f: "#e3ab82", c: "#cc7b5c", hair: ["#1f1c22", "#3a2a22", "#5a3a28", "#8a4b22"]},
	{f: "#c98d62", c: "#ad6545", hair: ["#1f1c22", "#3a2a22", "#5a3a28"]},
	{f: "#a66a43", c: "#8a4a30", hair: ["#1f1c22", "#3a2a22"]},
	{f: "#7c4a2e", c: "#a05a40", hair: ["#1f1c22", "#231815"]},
];
/** Clothes, their dark detail and the backdrop of the portrait. */
export const clothes = [
	{s: "#0f9b8e", d: "#0a5a55", backdrop: "#e0f5f2"},
	{s: "#d1508f", d: "#7a1f4d", backdrop: "#fce8f1"},
	{s: "#7a9a1f", d: "#445a0b", backdrop: "#f0f5dc"},
	{s: "#b07a1e", d: "#694507", backdrop: "#faf0d9"},
	{s: "#8a5bd0", d: "#4b2a85", backdrop: "#f0e8fb"},
	{s: "#3f83a6", d: "#1d4a63", backdrop: "#e3f0f7"},
	{s: "#c4563f", d: "#74291a", backdrop: "#fbe7e2"},
	{s: "#5d7a6c", d: "#2f463b", backdrop: "#e8efeb"},
];

/** The look of a person: always the same for the same id. */
export function lookOf(id: string) {
	let seed = 0x811c9dc5;
	for (const char of id) seed = Math.imul(seed ^ char.charCodeAt(0), 0x01000193);
	seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d);
	seed = (seed ^ (seed >>> 13)) >>> 0;
	const pick = <T>(from: T[]): T => {
		const item = from[seed % from.length];
		seed = Math.floor(seed / from.length);
		return item;
	};
	const hairstyle = pick(hairstyles);
	const {hair, ...skin} = pick(skins);
	const {backdrop, ...outfit} = pick(clothes);
	return {hairstyle, backdrop, colors: {...skin, ...outfit, h: pick(hair), k: "#1b1b1b", m: "#5a2219"}};
}

/** The face with the hair over it. */
export function headOf(hairstyle: string[]): string[] {
	return face.map((row, y) => [...row].map((cell, x) => (hairstyle[y]?.[x] ?? ".").replace(".", cell)).join(""));
}

/** Twice the grid with the corners cut (Scale2x), so that a 32 × 32 portrait does not need its own drawing. */
export function doubled(rows: string[]): string[] {
	const at = (y: number, x: number) => rows[y]?.[x] ?? ".";
	return rows.flatMap((row, y) => {
		let top = "";
		let bottom = "";
		for (let x = 0; x < row.length; x++) {
			const [cell, up, right, down, left] = [at(y, x), at(y - 1, x), at(y, x + 1), at(y + 1, x), at(y, x - 1)];
			top += left === up && left !== down && up !== right ? up : cell;
			top += up === right && up !== left && right !== down ? right : cell;
			bottom += down === left && down !== right && left !== up ? left : cell;
			bottom += right === down && right !== up && down !== left ? right : cell;
		}
		return [top, bottom];
	});
}

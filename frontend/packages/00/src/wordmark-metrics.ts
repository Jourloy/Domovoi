/**
 * Metrics of the wordmark (00.md section 20.8) that need no DOM, so the server can size the word before the browser has measured
 * anything. The advances are those of Lora 700 (the display face, `--a00-font-display`) in em, measured at 1000 px with
 * kerning off (`hmtx` of the variable face instanced at `wght` 700). The figures 0 to 9 are not in the groups below: the word draws lining
 * figures (`font-variant-numeric: lining-nums`, which Lora draws by default anyway), and their numbers are one table,
 * `WORDMARK_LINING_FIGURES`, that the estimate and the measurement in the browser both read. The browser measures the real ink box after mount and replaces the estimate; the word stays
 * hidden until then, so the estimate only has to reserve about the right room.
 */

/** The metrics of one lining figure of Lora 700, in em of the font size. */
export type WordmarkFigure = {
	/** The advance. */
	advance: number;
	/** How far the ink starts after the origin (the left side bearing). */
	left: number;
	/** How far the ink stops before the end of the advance (the right side bearing). */
	right: number;
	/** How far the ink rises above the baseline. */
	above: number;
	/** How far the ink falls below the baseline (the overshoot of a round figure). */
	below: number;
};

/**
 * The lining figures of the bundled face (`src/fonts/Lora.woff2`, the variable axis `wght` at 700): the glyphs `zero` to `nine` (the
 * default, proportional ones; `tnum` would give wider tabular ones) that `font-variant-numeric: lining-nums` keeps, from their outlines in
 * units of 1000 per em (no browser reports the ink of DOM text, and a canvas ignores that property). The measurement in the browser takes
 * the ink of a figure from here only when the DOM advances of the ten figures agree with this table, which proves that the face is this
 * one and that the figures are the proportional lining ones; for any other face the figures are measured like letters.
 */
export const WORDMARK_LINING_FIGURES: Readonly<Record<string, WordmarkFigure>> = {
	"0": {advance: 0.636, left: 0.043, right: 0.044, above: 0.716, below: 0.016},
	"1": {advance: 0.406, left: 0.006, right: 0.039, above: 0.716, below: 0},
	"2": {advance: 0.533, left: 0.039, right: 0.048, above: 0.716, below: 0},
	"3": {advance: 0.56, left: 0.035, right: 0.04, above: 0.716, below: 0.016},
	"4": {advance: 0.547, left: 0.012, right: 0.033, above: 0.716, below: 0},
	"5": {advance: 0.54, left: 0.044, right: 0.032, above: 0.765, below: 0.016},
	"6": {advance: 0.575, left: 0.046, right: 0.043, above: 0.716, below: 0.016},
	"7": {advance: 0.469, left: 0.015, right: 0.021, above: 0.7, below: 0.016},
	"8": {advance: 0.572, left: 0.056, right: 0.042, above: 0.716, below: 0.016},
	"9": {advance: 0.576, left: 0.043, right: 0.047, above: 0.716, below: 0.016},
};

/** Groups of characters with one advance: [characters, advance in em]. */
const ADVANCES: readonly (readonly [string, number])[] = [
	["'", 0.188],
	["’", 0.21],
	[".", 0.233],
	[",:", 0.25],
	["!", 0.258],
	["|", 0.259],
	[" ", 0.263],
	[";", 0.267],
	["()", 0.296],
	["j", 0.302],
	["l", 0.312],
	["\"", 0.326],
	["i", 0.327],
	["{}", 0.368],
	["f", 0.369],
	["[]", 0.386],
	["I", 0.387],
	["t", 0.413],
	["J", 0.451],
	["-", 0.471],
	["r", 0.48],
	["s", 0.485],
	["«»", 0.493],
	["г", 0.496],
	["?", 0.503],
	["z", 0.514],
	["cс", 0.518],
	["т", 0.523],
	["`aа", 0.524],
	["з", 0.526],
	["+<=>~", 0.53],
	["*", 0.533],
	["э", 0.536],
	["evеё", 0.538],
	["xх", 0.548],
	["yу", 0.551],
	["g", 0.557],
	["–", 0.563],
	["oбо", 0.566],
	["ь", 0.569],
	["FГ", 0.571],
	["bq", 0.573],
	["в", 0.579],
	["$", 0.588],
	["я", 0.591],
	["kк", 0.594],
	["d", 0.596],
	["ч", 0.597],
	["S", 0.598],
	["pр", 0.601],
	["LZ", 0.604],
	["u", 0.618],
	["h", 0.621],
	["EЁЕ", 0.624],
	["Ь", 0.634],
	["n", 0.638],
	["PР", 0.639],
	["ъ", 0.645],
	["З", 0.649],
	["TТ", 0.65],
	["Уий", 0.658],
	["BБВп", 0.661],
	["н", 0.666],
	["Y", 0.667],
	["AАд", 0.668],
	["&", 0.67],
	["л", 0.671],
	["ц", 0.684],
	["R", 0.686],
	["CС", 0.688],
	["Э", 0.689],
	["/X\\Х", 0.699],
	["V", 0.708],
	["KК", 0.712],
	["Я", 0.736],
	["Ч", 0.737],
	["Д", 0.745],
	["G", 0.754],
	["D", 0.759],
	["U", 0.76],
	["Ъ", 0.764],
	["OО", 0.769],
	["Q", 0.77],
	["N", 0.773],
	["Л", 0.787],
	["П", 0.792],
	["@", 0.793],
	["ф", 0.798],
	["м", 0.8],
	["HН", 0.807],
	["w", 0.811],
	["Ц", 0.813],
	["ИЙ", 0.819],
	["^", 0.823],
	["_", 0.832],
	["—", 0.845],
	["Ф", 0.857],
	["ы", 0.858],
	["ю", 0.866],
	["#", 0.871],
	["ж", 0.889],
	["%ш", 0.904],
	["m", 0.92],
	["щ", 0.927],
	["Ы", 0.961],
	["MМ", 0.972],
	["W", 1.016],
	["Ж", 1.037],
	["Ш", 1.1],
	["Щ", 1.111],
	["Ю", 1.119],
	["№", 1.176],
];

const ADVANCE = new Map<string, number>();
for (const [characters, advance] of ADVANCES) for (const character of Array.from(characters)) ADVANCE.set(character, advance);
for (const [digit, figure] of Object.entries(WORDMARK_LINING_FIGURES)) ADVANCE.set(digit, figure.advance);

/** The advance of a character the table does not know (an average lowercase of the face). */
const UNKNOWN_ADVANCE = 0.6;

/**
 * The ink of a character against its advance box, in em: [characters, left, right]: how far the ink starts after the origin and how far
 * it stops before the end of the advance (a negative number is an overhang: the hook of an f reaches past its box). The drawn word is
 * the advances minus the left bearing of its first letter and the right bearing of its last one, so a word that ends in f or starts
 * with a swash is not narrower than it is estimated.
 */
const BEARINGS: readonly (readonly [string, number, number])[] = [
	["j", -0.09, 0.065],
	["{", -0.005, 0.005],
	["b", -0.005, 0.03],
	["Ж", 0, 0],
	["JУ", 0, 0.025],
	["]", 0, 0.06],
	["}", 0.005, -0.005],
	["AYvyАу", 0.005, 0.005],
	["л", 0.005, 0.04],
	["V", 0.01, 0],
	["w", 0.01, 0.005],
	[")", 0.01, 0.025],
	["ч", 0.01, 0.04],
	["t", 0.015, -0.01],
	["W", 0.015, 0],
	["XХ", 0.015, 0.005],
	["TТт", 0.015, 0.015],
	["uЪъ", 0.015, 0.025],
	["Э", 0.015, 0.035],
	["xх", 0.02, 0.015],
	["hkж", 0.02, 0.02],
	["lд’", 0.02, 0.025],
	["«", 0.02, 0.035],
	["я", 0.02, 0.04],
	["ЛЧ", 0.02, 0.05],
	["&", 0.025, -0.005],
	["(", 0.025, 0.01],
	["к", 0.025, 0.02],
	["/U\\", 0.025, 0.025],
	["pДр", 0.025, 0.03],
	["f", 0.03, -0.055],
	["g", 0.03, -0.03],
	["q", 0.03, 0],
	["acас", 0.03, 0.015],
	["м", 0.03, 0.02],
	["deеё", 0.03, 0.025],
	["oЗоф", 0.03, 0.03],
	["Я", 0.03, 0.05],
	["Q", 0.035, -0.025],
	["r", 0.035, 0.005],
	["CС", 0.035, 0.01],
	["G", 0.035, 0.015],
	["mn»", 0.035, 0.02],
	["i", 0.035, 0.025],
	["э", 0.035, 0.03],
	["#OzОФ", 0.035, 0.035],
	["?", 0.035, 0.045],
	["цщ", 0.04, 0.025],
	["sбвгзийю", 0.04, 0.03],
	["%'+<=>нпшыь", 0.04, 0.04],
	["Z", 0.04, 0.045],
	["S", 0.045, 0.035],
	["*,M~М", 0.045, 0.04],
	["\".@", 0.045, 0.045],
	["KК", 0.05, 0],
	["FLPRГР", 0.05, 0.015],
	["ЩЬ", 0.05, 0.025],
	["BБВ", 0.05, 0.03],
	["DNЮ", 0.05, 0.035],
	["$EЁЕ", 0.05, 0.04],
	["-HIИЙНПШЫ–—№", 0.05, 0.05],
	[":;", 0.05, 0.055],
	["!", 0.055, 0.055],
	["[", 0.06, 0],
	["Ц", 0.06, 0.025],
	["^|", 0.06, 0.06],
	["_", 0.11, 0.11],
	["`", 0.155, 0.175],
];
const BEARING = new Map<string, readonly [number, number]>();
for (const [characters, left, right] of BEARINGS) for (const character of Array.from(characters)) BEARING.set(character, [left, right]);
for (const [digit, figure] of Object.entries(WORDMARK_LINING_FIGURES)) BEARING.set(digit, [figure.left, figure.right]);
/** The bearings of a character the table does not know. */
const UNKNOWN_BEARING: readonly [number, number] = [0.03, 0.03];

/**
 * Lora kerns a capital V, W or Y against the lowercase letter after it by a fixed amount (0.06 em; 0.065 for Y, 0.055 for W), and a T or
 * a Cyrillic Т a little (0.02 to 0.025 em), the only kerning that matters for a name (the averages over the lowercase vowels, from the
 * `kern` feature of the face at `wght` 700); the others pull a word in by about 0.2 percent on average (the factor below). Fitted to the
 * ink boxes of forty-seven names (Latin and Cyrillic): the estimate is within 1.6% of the measured width for a word of two letters or more.
 */
const INITIAL_PULL: ReadonlyMap<string, number> = new Map([
	["T", -0.02],
	["V", -0.06],
	["W", -0.055],
	["Т", -0.025],
	["Y", -0.065],
]);
const KERNING = 0.998;
/** The letter spacing of the word in em; the same value as in the CSS module (a tight setting: the letters of a name should almost touch). */
export const WORDMARK_TRACKING = -0.03;
/** The weight of the word: bold, so that a big word at 5% still reads as a mass and not as a hairline. */
export const WORDMARK_WEIGHT = 700;
/** Where the baseline of Lora sits in a line box of height 1 em (the face has an ascent of 1.006 and a descent of 0.274 em): em from the top. */
export const WORDMARK_BASELINE = 0.866;

const isLowercase = (character: string) => character !== character.toUpperCase() && character === character.toLowerCase();

/** How far the ink of the word starts after the origin of its first letter, in em: the shift that puts the ink on the left edge is its negative. */
export function wordmarkInkLeftEm(text: string): number {
	const first = Array.from(text)[0];
	return first === undefined ? 0 : (BEARING.get(first) ?? UNKNOWN_BEARING)[0];
}

/**
 * The drawn width of a word in em of its font size, tracking included: an estimate by the tables of advances and bearings. A one-letter
 * word is about 0.5 to 0.9 em wide, so the size it gets (container width over this number) reaches the cap of 1600 px, as the measured
 * size does.
 */
export function wordmarkInkEm(text: string): number {
	const characters = Array.from(text);
	if (!characters.length) return 0.25;
	let advances = 0;
	for (const character of characters) advances += ADVANCE.get(character) ?? UNKNOWN_ADVANCE;
	const left = (BEARING.get(characters[0]!) ?? UNKNOWN_BEARING)[0];
	const right = (BEARING.get(characters[characters.length - 1]!) ?? UNKNOWN_BEARING)[1];
	const second = characters[1];
	const pull = second !== undefined && isLowercase(second) ? (INITIAL_PULL.get(characters[0]!) ?? 0) : 0;
	const drawn = characters.length > 1 ? advances * KERNING + pull - left - right : advances - left - right;
	return Math.max(0.25, drawn + WORDMARK_TRACKING * Math.max(0, characters.length - 1));
}

/**
 * How far the ink of a character of Lora 700 rises above the baseline and how far it falls below it, in em, measured at 1000 px and
 * rounded to 0.005: [characters, above, below]. Flat lowercase letters rise to the x-height (0.5), round ones overshoot it, capitals
 * reach 0.7 to 0.72, ascenders (b, d, f, h, k, l) and the dot of i and j 0.755, a breve over й 0.75, a diaeresis over Ё 0.95;
 * descenders fall by 0.255 to 0.27 (g, j, p, q, y, у, р, ф), a comma by 0.185; a round letter overshoots the line by 0.015.
 */
const INK: readonly (readonly [string, number, number])[] = [
	["_", -0.05, 0.155],
	[",", 0.135, 0.185],
	[".", 0.14, 0.015],
	["-–—", 0.37, -0.26],
	["~", 0.4, -0.2],
	["=", 0.495, -0.235],
	["xzвгжикмнптхчшъыья", 0.5, 0],
	["vw", 0.5, 0.005],
	["л", 0.5, 0.015],
	["дцщ", 0.5, 0.185],
	["yу", 0.5, 0.27],
	["u", 0.51, 0.015],
	["mnr", 0.515, 0],
	["aceosаезосэю", 0.515, 0.015],
	["pqр", 0.515, 0.255],
	[":", 0.545, 0.015],
	[";", 0.545, 0.185],
	["<>", 0.555, -0.07],
	["«»", 0.555, 0.015],
	["+", 0.585, -0.135],
	["g", 0.605, 0.27],
	["@", 0.635, 0.1],
	["t", 0.64, 0.015],
	["BDEFHIKLPRTXYZБВГЕЖИКНПРТХЧШЪЫЬЯ", 0.7, 0],
	["VW", 0.7, 0.005],
	["MNМ", 0.7, 0.01],
	["JUЛУ", 0.7, 0.015],
	["ЦЩ", 0.7, 0.175],
	["Д", 0.7, 0.18],
	["\"'", 0.715, -0.49],
	["^", 0.715, -0.435],
	["*", 0.715, -0.285],
	["№", 0.715, 0.01],
	["!#%&?CGOSЗОСЭЮ", 0.715, 0.015],
	["Q", 0.715, 0.22],
	["AА", 0.72, 0],
	["й", 0.75, 0],
	["ё", 0.75, 0.015],
	["fhikl", 0.755, 0],
	["bd", 0.755, 0.015],
	["[]ф", 0.755, 0.255],
	["/\\j", 0.755, 0.27],
	["’", 0.76, -0.435],
	["(){|}", 0.76, 0.27],
	["б", 0.77, 0.015],
	["Ф", 0.77, 0.055],
	["`", 0.785, -0.565],
	["$", 0.835, 0.155],
	["Й", 0.925, 0],
	["Ё", 0.95, 0],
];
const INK_BY_CHARACTER = new Map<string, readonly [number, number]>();
for (const [characters, above, below] of INK) for (const character of Array.from(characters)) INK_BY_CHARACTER.set(character, [above, below]);
for (const [digit, figure] of Object.entries(WORDMARK_LINING_FIGURES)) INK_BY_CHARACTER.set(digit, [figure.above, figure.below]);
/** A character the table does not know: a capital's height and an overshoot. */
const UNKNOWN_INK: readonly [number, number] = [0.71, 0.015];

/**
 * The height of the ink above and below the baseline in em of the font size, by the letters of the word (the highest and the lowest
 * of them): an estimate from the table of the face, within 1% of the measured box. The browser measures the real box after mount.
 */
export function wordmarkInkVerticalEm(text: string): {ascent: number; descent: number} {
	let ascent = 0;
	let descent = 0;
	for (const character of Array.from(text)) {
		if (character === " ") continue;
		const [above, below] = INK_BY_CHARACTER.get(character) ?? UNKNOWN_INK;
		if (above > ascent) ascent = above;
		if (below > descent) descent = below;
	}
	// An empty word still has a box: one x-height of room.
	return ascent > 0 ? {ascent, descent} : {ascent: 0.4, descent: 0.01};
}

export const themes = {plain: "Plain", stars: "Stars", waves: "Waves", dawn: "Dawn"};
export type Appearance = {avatar: string; theme: keyof typeof themes; animated: boolean};
export const defaultAppearance: Appearance = {avatar: "auto", theme: "plain", animated: true};

/** Stable seeds in the existing portrait generator. The API stores only the key. */
export const portraits: Record<string, {seed: string; label: string}> = {
	"1": {seed: "portrait-21", label: "Short red hair"},
	"2": {seed: "portrait-30", label: "Dark curls"},
	"3": {seed: "portrait-7", label: "Teal beanie"},
	"4": {seed: "portrait-16", label: "Shoulder-length blond hair"},
	"5": {seed: "portrait-33", label: "Messy hair"},
	"6": {seed: "portrait-28", label: "Red bun"},
	"7": {seed: "portrait-22", label: "Side-swept bangs"},
	"8": {seed: "portrait-29", label: "Short haircut"},
};

export function portraitSeed(id: string, avatar: string) {
	return portraits[avatar]?.seed ?? id;
}

export function squareCrop(width: number, height: number) {
	const side = Math.min(width, height);
	return {x: (width - side) / 2, y: (height - side) / 2, side};
}

/** Send only the square thumbnail, without the original file or its metadata. */
export async function thumbnail(file: File) {
	const bitmap = await createImageBitmap(file);
	try {
		const {x, y, side} = squareCrop(bitmap.width, bitmap.height);
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 96;
		const context = canvas.getContext("2d")!;
		context.imageSmoothingQuality = "high";
		context.drawImage(bitmap, x, y, side, side, 0, 0, 96, 96);
		return canvas.toDataURL("image/png");
	} finally {
		bitmap.close();
	}
}

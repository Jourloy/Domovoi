import {clamp, dither, mix} from "./landing-motion";

/** One canvas pixel is a square of 4 px, as everywhere in the cast. */
const CELL = 4;
/** The minutes of the night at which the sky begins to turn pale and is all light. */
const DAWN = [1730, 1900];
const DAY = [23 * 60, 32 * 60];
/** The windows of the house go out when somebody gets up. */
const LIGHTS_OUT = 1880;

const moon = ["...www..", ".www....", "www.....", "www.....", "www.....", "wwww...w", ".wwwwww.", "..wwww.."];
const house = [
	".........rr.........",
	".......rrrrrr..rr...",
	".....rrrrrrrrrrrr...",
	"...rrrrrrrrrrrrrr...",
	".rrrrrrrrrrrrrrrrrr.",
	"rrrrrrrrrrrrrrrrrrrr",
	"..hhhhhhhhhhhhhhhh..",
	"..hhyyyhhhhhhyyyhh..",
	"..hhyyyhhddhhyyyhh..",
	"..hhyyyhhddhhyyyhh..",
	"..hhhhhhhddhhhhhhh..",
	"..hhhhhhhddhhhhhhh..",
];

const chance = (seed: number) => {
	const value = Math.sin(seed) * 43758.5;
	return value - Math.floor(value);
};
const stars = Array.from({length: 150}, (_, i) => [1, 2, 3].map(n => chance(i * 91.7 + n * 47.3)));

/** The sky over the night shift: stars, the moon at the hour of the night, the house and the dawn. Returns the function that paints it. */
export function createSky(canvas: HTMLCanvasElement, scene: HTMLElement, calm: Element[]) {
	const pen = canvas.getContext("2d");
	let time = 0;
	const stamp = (rows: string[], paint: Record<string, string>, x: number, y: number, size: number) =>
		rows.forEach((row, j) =>
			[...row].forEach((letter, i) => {
				if (!paint[letter]) return;
				pen!.fillStyle = paint[letter];
				pen!.fillRect(Math.round(x) + i * size, Math.round(y) + j * size, size, size);
			})
		);
	return (now: number, dt: number) => {
		time += dt;
		const width = Math.ceil(canvas.clientWidth / CELL);
		const height = Math.ceil(canvas.clientHeight / CELL);
		if (!pen || !width) return;
		if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, {width, height});
		pen.clearRect(0, 0, width, height);
		const style = getComputedStyle(canvas);
		const [ink, ...foil] = ["night-ink", "foil-lilac", "foil-pink", "foil-yellow", "foil-blue"].map(name => style.getPropertyValue(`--a00-${name}`));
		const yellow = foil[2];
		const dawn = clamp((now - DAWN[0]) / (DAWN[1] - DAWN[0]));
		const ground = height - 10;
		const wide = width * CELL > 760;

		// No stars behind the words.
		const origin = canvas.getBoundingClientRect();
		const quiet = calm.map(element => {
			const box = element.getBoundingClientRect();
			return [(box.left - origin.left) / CELL - 2, (box.top - origin.top) / CELL - 2, (box.right - origin.left) / CELL + 2, (box.bottom - origin.top) / CELL + 2];
		});
		for (const [sx, sy, kind] of stars) {
			const x = Math.floor(sx * width);
			const y = Math.floor(sy * (height - 12));
			if (quiet.some(([left, top, right, bottom]) => x > left && x < right && y > top && y < bottom)) continue;
			if (Math.sin(time * (0.6 + kind * 1.6) + kind * 40) < -0.55 || kind < dawn * 0.9) continue;
			pen.fillStyle = kind > 0.9 ? yellow : kind > 0.5 ? ink : "#6d6d78";
			pen.fillRect(x, y, 1, 1);
		}
		// The dawn climbs from the ground by pixels.
		for (let up = 0; up < 58 * dawn; up++) {
			const share = 1 - up / (58 * dawn);
			const y = ground - up;
			for (let x = 0; x < width; x++) {
				const level = (dither[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
				if (share * 1.25 < level) continue;
				pen.fillStyle = foil[clamp(Math.floor(share * 2.4 + level - 0.5), 0, 2)];
				pen.fillRect(x, y, 1, 1);
			}
		}
		const hour = (now - DAY[0]) / (DAY[1] - DAY[0]);
		stamp(moon, {w: ink}, mix(15, width - 39, hour), scene.offsetTop / CELL + 44 - Math.sin(hour * Math.PI) * 34 - hour * 18, 3);
		const size = wide ? 3 : 2;
		stamp(house, {r: "#d97757", h: ink, y: now < LIGHTS_OUT ? yellow : foil[3], d: "#181918"}, width * (wide ? 0.56 : 0.3), ground - 12 * size, size);
		pen.fillStyle = ink;
		pen.fillRect(0, ground, width, 1);
	};
}

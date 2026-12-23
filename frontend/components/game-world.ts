import {
	BoxGeometry,
	Color,
	Float32BufferAttribute,
	InstancedMesh,
	Matrix4,
	MeshBasicMaterial,
	OrthographicCamera,
	Scene,
	WebGLRenderer,
} from "three";
import {closed, ghost as ghostRows, marks, open} from "./agent-mark";

/*
 * The landing scene and the build scene of a project draw the same pixel world: its sprites, islands, ghosts, the level with
 * the cat and the store are here, and each scene keeps only its own timeline.
 */
export const ink = "#202868";
export const blue = "#4b57c9";
export const ice = "#a3adfa";
export const snow = "#ffffff";
const palette = {k: ink, b: blue, i: ice, w: snow};
export const fps = 20;

// Turn each row into runs once, before the animation starts.
export function sprite(rows: string[]) {
	return rows.flatMap((row, y) =>
		Array.from(row.matchAll(/([^.])\1*/g), run => ({
			x: run.index,
			y,
			width: run[0].length,
			color: run[1],
		}))
	);
}

const body = sprite(ghostRows);
const eyes = sprite(open);
const blink = sprite(closed);
export const sapling = sprite([
	"...k...",
	"..kwk..",
	"..wik..",
	".kwibk.",
	"..ibk..",
	".kwibk.",
	"kibkbkk",
	"...k...",
]);
export const pine = sprite([
	"......k......",
	".....kwk.....",
	".....wik.....",
	"....wwibk....",
	"...kwibbbk...",
	"....bkbkk....",
	"...kwibibk...",
	"..kwwibbbbk..",
	".kibbkbbkkbk.",
	"...kbibbbk...",
	"..kwwiibbbk..",
	".kwwibbibbbk.",
	"kibkbbkkbkbkk",
	"..kkbkkbkkk..",
	".....kkk.....",
	".....kkk.....",
]);
export const cat = sprite([
	".....kk....kk..",
	".....kwk..kwk..",
	".....kwwkkwwkk.",
	"....kwwwwwwwwk.",
	"....kwwwkwwwkk.",
	".kk.kwwwkwwwwk.",
	"kwk.kiwwwwwwk..",
	"kwkkkkbbbbbbk..",
	".kwiwwiiwwik...",
	"..kwwwwwwwik...",
	"..kiwwiiiikk...",
	"...kkkkkkk.....",
]);
export const gem = sprite([
	"..kkkkk..",
	".kwwiiik.",
	"kwiibbibk",
	"kibwwbbbk",
	".kbwibik.",
	"..kbibk..",
	"...kbk...",
	"....k....",
]);
export const pad = sprite([
	"..kkkkkkkkkkk..",
	".kwwwwwwwwwwwk.",
	".kwkwiwwwwwbwk.",
	"kwkkkwiwwbwwwik",
	"kiwkwikkkiwwwik",
	"kiwikk...kkiwik",
	".kkk.......kkk.",
]);
export const lens = sprite([
	"..kkkk...",
	".kwiibk..",
	"kwiiiwk..",
	"kiiiiwk..",
	".kwwkk...",
	"..kkkkk..",
	"......kk.",
	".......kk",
]);
export const check = sprite(["......ww", ".....ww.", "w...ww..", "ww.ww...", ".www....", "..w....."]);

export function progress(time: number, start: number, end: number) {
	return Math.max(0, Math.min(1, (time - start) / (end - start)));
}

export type Stop = [time: number, x: number, y: number, lift?: number];

export const islands = [
	{x: 54, y: 72, build: 0.2, plant: 1.9, pack: 15.7},
	{x: 150, y: 63, build: 2.9, plant: 4.2, pack: 17.7},
	{x: 246, y: 72, build: 5.6, plant: 6.9, pack: 19.7},
];
const gems = [
	{x: 102, place: 1.6, collect: 11.3},
	{x: 198, place: 3.8, collect: 13.7},
];

// Arrival times also drive the work at each stop. The last coordinate lifts a flight into an arc.
const builder: Stop[] = [
	...islands.flatMap(({build, x, y}): Stop[] => [
		[build, x - 24, y - 23, -10],
		[build + 1.5, x + 24, y - 23],
	]),
	[7.7, 282, 64],
	[8.8, 198, 83],
	[10.5, 103, 82, -4],
	[11.8, 19, 62, -12],
	[13.2, 39, 37, 10],
	...islands.flatMap(({pack, x, y}, index): Stop[] => [
		[pack, x, y - 36, index === 1 ? -10 : 9],
		[pack + 0.8, x, y - 36],
	]),
	[22.9, 87, 43, 13],
	[23.5, 89, 39],
	[24.5, 124, 29, 6],
	[26.5, 30, 49, -14],
];
const gardener: Stop[] = [
	[0, 149, 27],
	[1.25, 43, 17, 5],
	...islands.flatMap(({plant, x, y}, index): Stop[] => [
		[plant, x - 17, y - 34, index === 0 ? 0 : 16],
		[plant + 0.6, x - 17, y - 34],
	]),
	[9.6, 58, 38, 17],
	[10.5, 58, 38],
	[11.9, 69, 33],
	[12.95, 137, 26, 7],
	[14.3, 161, 30],
	[15.15, 212, 36, 7],
	[16.4, 208, 49],
	[18.1, 278, 27, 11],
	[20.6, 278, 40, -5],
	[22.8, 194, 34, 11],
	[24.5, 179, 42],
	[26.5, 149, 27, -16],
];
const tester: Stop[] = [
	[0, 252, 29],
	...gems.flatMap(({place, x}): Stop[] => [
		[place, x, 20, 6],
		[place + 0.5, x, 20],
	]),
	[5.9, 277, 26, 5],
	[7.4, 262, 19, 6],
	[8.4, 262, 31],
	...gems.flatMap(({collect, x}): Stop[] => [
		[collect - 0.7, x, 18, 4],
		[collect + 0.5, x, 18],
	]),
	[15.2, 265, 25, 5],
	[15.85, 265, 25],
	[17.1, 77, 14],
	[18.8, 54, 21, 2],
	[21, 33, 24, 6],
	[24.5, 38, 20],
	[26.5, 252, 29, 7],
];

export function fly(route: Stop[], t: number) {
	for (let i = 1; i < route.length; i++) {
		const [start, x, y] = route[i - 1];
		const [end, toX, toY, lift = 0] = route[i];
		if (t < end) {
			const u = progress(t, start, end);
			return {x: x + (toX - x) * u, y: y + (toY - y) * u - 4 * lift * u * (1 - u)};
		}
	}
	const [, x, y] = route[route.length - 1];
	return {x, y};
}

export type Colors = Record<string, string>;
export type Pixels = NonNullable<ReturnType<typeof createPixels>>;

export function createPixels(canvas: HTMLCanvasElement) {
	const context = canvas.getContext("webgl2", {alpha: true, antialias: false});
	if (!context) return null;
	const renderer = new WebGLRenderer({canvas, context, alpha: true});
	const scene = new Scene();
	const camera = new OrthographicCamera(0, 300, 100, 0, 0, 400);
	camera.position.z = 200;

	// One draw call for both the relief of the islands and the flat pixel characters.
	const cube = new BoxGeometry();
	const normals = cube.getAttribute("normal");
	const shades = [];
	for (let i = 0; i < normals.count; i++) {
		const light = normals.getX(i) ? 0.48 : 1;
		shades.push(light, light, light);
	}
	cube.setAttribute("color", new Float32BufferAttribute(shades, 3));
	const material = new MeshBasicMaterial({vertexColors: true});
	const blocks = new InstancedMesh(cube, material, 2048);
	// Oblique projection. Each four pixels of depth shift the back edge two right and one up.
	blocks.matrixAutoUpdate = false;
	blocks.matrix.makeShear(0, 0, 0, 0, -0.5, -0.25);
	blocks.frustumCulled = false;
	scene.add(blocks);
	const matrix = new Matrix4();
	const pickup = new Matrix4();
	const paint = new Color();

	function box(x: number, y: number, w: number, h: number, color: string, depth = 0.1) {
		matrix.makeScale(w, h, depth);
		matrix.setPosition(Math.round(x) + w / 2, 100 - Math.round(y) - h / 2, -depth / 2);
		place(matrix, color);
	}

	/** A block with a transform of its own, such as a piece of a model on the turntable. */
	function place(transform: Matrix4, color: string) {
		blocks.setMatrixAt(blocks.count, transform);
		blocks.setColorAt(blocks.count++, paint.set(color));
	}

	function stamp(pixels: ReturnType<typeof sprite>, x: number, y: number, colors: Colors = palette) {
		for (const pixel of pixels) box(x + pixel.x, y + pixel.y, pixel.width, 1, colors[pixel.color]);
	}

	function spark(x: number, y: number, color: string, size = 1) {
		box(x - size, y, 2 * size + 1, 1, color);
		box(x, y - size, 1, 2 * size + 1, color);
	}

	return {
		box,
		place,
		stamp,
		spark,
		/** How many blocks the frame has so far: those drawn after it can be packed away. */
		mark: () => blocks.count,
		/** Pulls the blocks drawn since `start` into a point above (x, y) while `packed` goes from 0 to 1. */
		pack(start: number, packed: number, x: number, y: number) {
			if (packed <= 0) return;
			const shrink = 1 - packed;
			pickup.makeScale(shrink, shrink, shrink);
			pickup.setPosition(x * packed, (100 - y + 21) * packed, 0);
			for (let i = start; i < blocks.count; i++) {
				blocks.getMatrixAt(i, matrix);
				blocks.setMatrixAt(i, matrix.premultiply(pickup));
			}
		},
		clear() {
			blocks.count = 0;
		},
		render() {
			blocks.instanceMatrix.needsUpdate = true;
			blocks.instanceColor!.needsUpdate = true;
			renderer.render(scene, camera);
		},
		dispose() {
			blocks.dispose();
			cube.dispose();
			material.dispose();
			renderer.dispose();
		},
	};
}

/** An island rises column by column from `build`, in the sparks of whoever builds it. */
export function terrain(px: Pixels, index: number, x: number, y: number, t: number, build: number, color: string) {
	const {box, spark} = px;
	for (let column = -3; column <= 3; column++) {
		const seed = (column + 3) * 13 + index * 7;
		const drop = progress(t - build, (column + 3) / 4, (column + 3) / 4 + 0.32);
		if (!drop) break;
		const left = x + column * 8 - 10;
		const top = y + 3 - Math.round(11 * (1 - drop * drop));
		const height = 14 - 3 * Math.abs(column) + (seed % 5);
		box(left, top, 8, height + 3, ink, 24);
		box(left, top, 8, 5 + (seed % 4), blue, 24);
		box(left, top, 8, 3, ice, 24);
		box(left, top, 8, 1, snow, 24);
		box(left + 12, top - 7, 8, 1, ice);
		box(left + 3, top - 4, 2, 1, ice);
		box(left + 1, top + 2, 2, (seed % 5) + 2, ice);
		box(left + 4, top + 4, 2, 1, ice);
		box(left + 5, top + 6, 3, (seed % 3) + 1, ink);
		box(left + 3, top + height, 2, 1, blue);
		box(left + 1, top + height + 2, 3, (seed % 4) + 1, ink);
		if (seed % 3) box(left + 2, top + height + 5, 2, 2, blue, 4);
		if (drop < 1) spark(left + 4, top - 8, color, 2);
	}
}

/** A sapling planted at `plant` drops onto the island of height `y` and grows into a pine from `left`. */
export function tree(px: Pixels, left: number, y: number, t: number, plant: number, color: string) {
	const planted = progress(t, plant, plant + 0.45);
	if (planted < 1) px.stamp(sapling, left + 3, y - 26 + 17 * planted);
	else px.stamp(pine, left, y - 17);
	if (t < plant + 0.7) px.spark(left + 13, y - 4, color, 2);
}

/** A ghost looks the way it flies from `previous` and either holds something in both hands or waves them. */
export function ghost(
	px: Pixels,
	colors: Colors,
	x: number,
	y: number,
	previous: {x: number; y: number},
	t: number,
	phase: number,
	holding: boolean
) {
	const {box, stamp} = px;
	const dx = previous.x - x;
	if (Math.abs(dx) > 10) {
		for (let i = 1; i <= 3; i++) {
			box(x + Math.sign(dx) * 9 + (dx * i) / 3, y + 5 + ((previous.y - y) * i) / 3, 4 - i, 1, colors.c);
		}
	}
	stamp(body, x - 16, y - 10, colors);
	box(x - 6, y - 6, 2, 1, colors.c);
	box(x - 4, y - 7, 2, 1, colors.c);
	const blinking = (t + phase) % 3.8 < 0.16;
	stamp(blinking ? blink : eyes, x - 7 - Math.sign(dx), y + (blinking ? 0 : -2), colors);
	for (const side of [-1, 1]) {
		const hand = x + side * (holding ? 8 : 12.5);
		box(hand - 1.5, y + (holding ? 8 : 5) + side * Math.sin(t * 7 + phase), 3, 3, colors.b);
	}
}

export function store(px: Pixels, x: number, y: number, published: boolean) {
	const {box, stamp} = px;
	box(x - 21, y, 38, 3, ink, 10);
	box(x - 21, y, 38, 1, ice, 10);
	box(x - 19, y - 24, 34, 24, ink, 10);
	box(x - 17, y - 15, 30, 13, ice);
	box(x - 6, y - 15, 9, 15, ink);
	box(x - 4, y - 13, 5, 10, blue);
	for (const side of [-13, 6]) {
		box(x + side, y - 13, 5, 8, snow);
		box(x + side, y - 5, 5, 1, blue);
	}
	for (let i = 0; i < 9; i++) {
		const left = x - 20 + i * 4;
		const color = i % 2 ? snow : blue;
		box(left, y - 23, 4, 6, color, 12);
		box(left + 1, y - 17, 2, 1, color);
	}
	box(x - 9, y - 38, 15, 13, ink, 4);
	box(x - 5, y - 32, 7, 5, snow);
	box(x - 4, y - 35, 5, 3, snow);
	box(x - 3, y - 34, 3, 2, ink);
	if (published) stamp(check, x - 6, y - 13);
}

export function flag(px: Pixels, x: number, y: number, height: number) {
	px.box(x, y, 2, Math.round(height), ink);
	for (let i = 0; i < 12; i++) {
		const row = Math.floor(i / 4);
		px.box(x + 2 + (i % 4) * 3, y + row * 3, 3, 3, i % 2 === row % 2 ? ink : snow);
	}
}

/** The gems hang where they were placed; from `play` the cat runs across the islands and collects both. */
export function level(px: Pixels, t: number, placed: {x: number; place: number; collect: number}[], play: number) {
	const {box, stamp, spark} = px;
	for (const {x, place, collect} of placed) {
		if (t < place) continue;
		if (t < collect) {
			stamp(gem, x - 4, 29 + progress(t, place, place + 0.5) * 5 + Math.sin(t * 4));
		} else if (t < collect + 0.6) {
			const spread = (t - collect) * 24;
			spark(x - spread, 37 - spread, blue);
			spark(x + spread, 37 + spread, snow, 2);
		}
	}
	if (t < play || t >= play + 5.4) return;
	const first = progress(t - placed[0].collect, -0.8, 0.8);
	const second = progress(t - placed[1].collect, -0.8, 0.8);
	const run = t - play;
	const x =
		58 +
		8 * progress(run, 0.5, 0.9) +
		72 * first +
		24 * progress(run, 2.5, 3.3) +
		72 * second +
		13 * progress(run, 4.9, 5.4);
	const y = 60 + 12 * progress(run, 0, 0.5) - 9 * (first - second) - 25 * (Math.sin(Math.PI * first) + Math.sin(Math.PI * second));
	const step = Math.round(Math.sin(t * 15));
	if (first % 1 === 0 && second % 1 === 0) box(x - 6, y, 13, 1, ice);
	box(x - 4 + step, y - 2, 3, 2, ink);
	box(x + 2 - step, y - 2, 3, 2, ink);
	stamp(cat, x - 7, y - 13);
}

/** Confetti from (x, y), `age` seconds after the burst. */
export function confetti(px: Pixels, x: number, y: number, age: number) {
	for (let i = 0; i < 24; i++) {
		px.box(
			x + Math.cos(i * 4) * age * 45,
			y - Math.sin(i) * age * 26 - 30 * age + 27 * age * age,
			2,
			2,
			i % 2 ? blue : ice
		);
	}
}

export function createGame(canvas: HTMLCanvasElement) {
	const px = createPixels(canvas);
	if (!px) return null;
	const {box, stamp, spark} = px;

	function island(index: number, t: number) {
		const {x, y, build, plant, pack} = islands[index];
		if (t <= build || t >= pack + 0.8) return;
		const start = px!.mark();
		terrain(px!, index, x, y, t, build, marks.claude.b);
		if (t >= plant) tree(px!, x - 23, y, t, plant, marks.codex.b);
		if (index === 2) {
			const raise = progress(t, 7.4, 8.4);
			if (t >= 7.4) flag(px!, 262, 30 + 17 * raise, 9 + 16 * raise);
			if (t >= 15) stamp(cat, 240, 59);
		}
		// Pull this entire piece of the level, including its props, into Claude's cartridge.
		px!.pack(start, progress(t, pack, pack + 0.8), x, y);
	}

	function agent(mark: keyof typeof marks, route: Stop[], t: number, phase: number) {
		const {x, y: altitude} = fly(route, t);
		const cheer = t >= 23.5 && t < 24.5 ? 4 * Math.abs(Math.sin(t * 7)) : 0;
		const y = altitude + Math.sin(t * 5 + phase) - cheer;
		const holding =
			(mark === "codex" && t < 15) ||
			(mark === "claude" && (t < 7.4 || (t >= 15 && t < 23.5))) ||
			(mark === "antigravity" && t < 8.4);
		ghost(px!, {w: snow, ...marks[mark]}, x, y, fly(route, Math.max(0, t - 0.3)), t, phase, holding);
		return {x, y};
	}

	function antigravity(t: number) {
		const {x, y} = agent("antigravity", tester, t, 3);
		if (gems.some(({place}) => t >= place - 1.65 && t < place)) stamp(gem, x - 4, y + 8);
		if (t >= 5.9 && t < 7.4) flag(px!, x, y + 11, 9);
		for (const {collect} of gems) {
			if (t >= collect - 0.7 && t < collect) stamp(lens, x + 7, y + 5);
			if (t >= collect && t < collect + 0.7) stamp(check, x + 12, y - 6, {w: ink});
		}
		if (t >= 14.8 && t < 15.9) stamp(check, x + 12, y - 6, {w: ink});
	}

	function codex(t: number) {
		const {x, y} = agent("codex", gardener, t, 2);
		if (islands.some(({plant}) => t >= plant - 1.9 && t < plant)) stamp(sapling, x - 3, y + 8);
		if (t >= 9.6 && t < 15) stamp(pad, x - 7, y + 7);
	}

	function claude(t: number) {
		const {x, y} = agent("claude", builder, t, 1);
		if (t < 7.4) {
			box(x - 6, y + 10, 9, 5, blue, 6);
			box(x - 6, y + 9, 9, 2, snow, 6);
		} else if (t >= 15 && t < 23.5) {
			const drop = progress(t, 22.9, 23.5);
			const left = x - 10 + (54 - x) * drop;
			const top = y + 8 + (50 - y) * drop;
			box(left, top, 19, 20, ink, 4);
			box(left + 2, top + 2, 15, 13, ice);
			if (t >= 20.3) stamp(cat, left + 2, top + 2);
			else if (t >= 16.4) stamp(sapling, left + 6, top + 5);
			for (const [i, {pack}] of islands.entries()) {
				const fill = progress(t, pack, pack + 0.8);
				box(left + 2 + i * 5, top + 16, 4, 2, fill === 1 ? snow : blue);
				if (fill > 0 && fill < 1) {
					spark(left - 2, top + 22 - 16 * fill, marks.claude.b, 2);
					spark(left + 21, top + 22 - 16 * fill, marks.claude.b, 2);
				}
			}
		}
	}

	let frame = 0;
	return {
		nextFrame() {
			const t = Math.max(0, frame / fps - 0.5);
			frame = (frame + 1) % (27 * fps);
			px.clear();
			for (let i = 0; i < islands.length; i++) island(i, t);
			if (t >= 18.8 && t < 25.4) store(px, 54, 72, t >= 23.5);
			level(px, t, gems, 9.6);
			claude(t);
			codex(t);
			antigravity(t);
			if (t >= 23.5 && t < 24.6) confetti(px, 54, 37, t - 23.5);
			px.render();

			if (t < 2.1) return "Claude builds the islands";
			if (t < 4.5) return "Antigravity places the gems";
			if (t < 7.4) return "Codex plants the trees";
			if (t < 9.6) return "Antigravity marks the finish";
			if (t < 12.5) return "Codex plays the level";
			if (t < 15.7) return "Antigravity checks both gems";
			if (t < 20.5) return "Claude packages the game";
			if (t < 23.5) return "Claude delivers it to the store";
			return t < 25.4 ? "We’re live!" : "Next level!";
		},
		dispose: px.dispose,
	};
}

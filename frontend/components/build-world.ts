import {Matrix4} from "three";
import type {BuildActivity} from "@/lib/builds";
import {marks} from "./agent-mark";
import {
	blue,
	cat,
	createPixels,
	flag,
	fly,
	fps,
	gem,
	ghost,
	ice,
	ink,
	islands,
	level,
	pad,
	pine,
	progress,
	sapling,
	snow,
	sprite,
	terrain,
	tree,
	type Colors,
	type Stop,
} from "./game-world";

export {fps};

const plain = {b: "#8b8fa3", 1: "#8b8fa3", 2: "#8b8fa3", 3: "#8b8fa3", k: "#1f2130", c: "#d3d5de"};
const glass = sprite([
	"....kkkkkk......",
	"..kkwwwwwwkk....",
	".kwwwiiiiiiik...",
	".kww......iik...",
	"kww...w....ibk..",
	"kw...w......bk..",
	"kw..........bk..",
	"kw..........bk..",
	"kww........bbk..",
	".kw.......bkk...",
	".kww.....bbkk...",
	"..kkbbbbkkkbkk..",
	"....kkkkkk.kkbk.",
	"............kkbk",
	".............kkk",
	"..............kk",
]);
const pencil = sprite([
	"..........kk..",
	".........kwwk.",
	"........kiwwk.",
	".......kbbik..",
	"......kwbbk...",
	".....kwbbk....",
	"....kwbbk.....",
	"...kwbbk......",
	"..kwbbk.......",
	".kiibk........",
	".kwwk.........",
	".kwk..........",
	"kkk...........",
]);
const pointer = sprite([
	"k..........",
	"kk.........",
	"kwk........",
	"kwwk.......",
	"kwwwk......",
	"kwwwwk.....",
	"kwwwwwk....",
	"kwwwwwwk...",
	"kwwwwwwwk..",
	"kwwwwwkkkk.",
	"kwwkwwk....",
	"kwkkkwwk...",
	"kk..kwwk...",
	".....kk....",
]);
const camera = sprite([
	"..kkkk..kkkk........",
	".kwiibkkwiibk.......",
	".kiwibkkiwibk.......",
	".kiibbkkiibbk.......",
	"..kkkk..kkkk.....kk.",
	"kkkkkkkkkkkkk..kkbk.",
	"kwwwwwwwwwwwkkkibkk.",
	"kiibbbbbbbbbkkibbkk.",
	"kibkkkkbbbbbkkibbkk.",
	"kibkwwkbbbbbkkibbkk.",
	"kibkkkkbbbbbkkibbkk.",
	"kbbbbbbbbbbbkkkibkk.",
	"kkkkkkkkkkkkk..kkbk.",
	".....kkk.........kk.",
]);

const cards = [76, 150, 224];
const inspect: Stop[] = [
	[0, 76, 20], [1, 76, 20], [1.7, 150, 20, 6], [3, 150, 20],
	[3.7, 224, 20, 6], [4.8, 224, 20], [6, 76, 20, 8],
];
const construction = islands.flatMap(({x, y}, i): Stop[] => [
	[i * 2, x - 29, y - 39],
	[i * 2 + 1.5, x + 20, y - 39],
]);
const gems = [{x: 102, place: -1, collect: 1.7}, {x: 198, place: -1, collect: 4.1}];
const play: Stop[] = [
	[0, 58, 28], [0.9, 58, 28], [1.7, 102, 14, 4], [2.5, 138, 25],
	[3.3, 162, 25], [4.1, 198, 14, 4], [4.9, 234, 28], [6, 247, 28],
];

export function createBuild(canvas: HTMLCanvasElement) {
	const pixels = createPixels(canvas);
	if (!pixels) return null;
	const px = pixels;
	const {box, stamp, spark} = px;
	let frame = 0;

	function agent(colors: Colors, t: number, x: number, y: number, previous = {x, y}) {
		ghost(px, colors, x, y + Math.sin(t * 5), previous, t, 1, true);
	}

	/** A project window: a thumbnail and the bars the analyst compares across projects. */
	function market(t: number, colors: Colors, choosing: boolean) {
		const {x, y} = fly(inspect, t);
		for (const [i, center] of cards.entries()) {
			const active = Math.abs(center - x) < 28;
			const top = (choosing ? 22 : 41) - (active ? 3 : 0);
			box(center - 28, top, 56, 38, ink, 6);
			box(center - 26, top + 2, 52, 5, active ? blue : ice);
			for (let j = 0; j < 3; j++) box(center - 24 + 4 * j, top + 4, 2, 1, snow);
			box(center - 26, top + 8, 52, 28, snow);
			box(center - 23, top + 11, 19, 18, ice);
			stamp([pine, cat, gem][i], center - [20, 21, 18][i], top + [12, 14, 16][i]);
			box(center - 23, top + 31, 14, 2, blue);
			const heights = [[8, 17, 11, 14], [5, 10, 8, 20], [16, 9, 14, 7]][i];
			for (const [j, h] of heights.entries()) {
				const height = choosing ? h : h + Math.round(2 * Math.sin(t * 3 + j + i));
				box(center + j * 6, top + 30 - height, 4, height, active ? blue : ice);
				box(center + j * 6, top + 30 - height, 4, 2, ink);
			}
			box(center - 1, top + 31, 24, 2, ink);
			if (choosing) {
				box(center, top + 38, 2, 70 - top - 38, active ? blue : ice);
				box(center - 2, 68, 6, 6, active ? ink : blue);
			}
		}
		if (choosing) {
			box(cards[0], 70, cards[2] - cards[0], 2, blue);
			stamp(pointer, x, 65 + 2 * Math.sin(t * 4));
		} else {
			agent(colors, t, x, y, fly(inspect, t - 0.25));
			stamp(glass, x + 3 + 4 * Math.sin(t * 4), y + 8);
		}
	}

	/** The same three studies are painted on easels, then inspected without the artist. */
	function pictures(t: number, colors: Colors, reviewing: boolean) {
		for (const [i, center] of cards.entries()) {
			const top = reviewing ? 22 : 40;
			for (const side of [-16, 13]) box(center + side, top + 36, 3, 10, ink, 4);
			box(center - 30, top + 35, 60, 4, blue, 4);
			box(center - 26, top, 52, 36, ink, 4);
			box(center - 24, top + 2, 48, 32, snow);
			box(center - 22, top + 4, 44, 28, ice);
			box(center + 11, top + 7, 5, 5, snow);
			for (let j = 0; j < 9; j++) box(center - 22 + j * 2, top + 23 - j, 36 - j * 4, j + 1, blue);
			box(center - 22, top + 24, 44, 8, snow);
			box(center - 22, top + 28, 44, 4, blue);
			if (i === 0) {
				stamp(pine, center - 7, top + 10);
				stamp(sapling, center - 17, top + 18);
				stamp(sapling, center + 11, top + 18);
			} else if (i === 1) stamp(cat, center - 7, top + 14);
			else {
				stamp(gem, center - 4, top + 11);
				spark(center + 7, top + 14, snow, 2);
				box(center - 5, top + 24, 11, 2, ice);
			}
			if (reviewing) continue;
			const width = Math.round(44 * progress(t, i * 2, i * 2 + 1.6));
			if (width < 44) box(center - 22 + width, top + 4, 44 - width, 28, snow);
		}
		if (reviewing) {
			const {x} = fly(inspect, t);
			stamp(glass, x - 6 + 6 * Math.sin(t * 4), 35 + 4 * Math.cos(t * 4));
		} else {
			const index = Math.min(2, Math.floor(t / 2));
			const time = t - index * 2;
			const x = cards[index] - 22 + 44 * progress(time, 0, 1.6) + (index < 2 ? 30 * progress(time, 1.6, 2) : 0);
			const y = 22 + 3 * Math.sin(t * 11);
			agent(colors, t, x + 11, y, {x: x + 4, y});
			stamp(pencil, x, y + 7);
			spark(x, y + 22, colors.b, 2);
		}
	}

	function planning(t: number, colors: Colors) {
		box(149, 47, 2, 8, blue);
		box(75, 53, 150, 2, blue);
		box(126, 17, 48, 32, ink, 4);
		box(128, 19, 44, 28, snow);
		box(141, 15, 18, 6, blue);
		box(145, 16, 10, 2, ice);
		for (const [i, x] of cards.entries()) {
			const y = 25 + 7 * i;
			const fill = progress(t, 1.8 * i, 1.8 * i + 1.2);
			box(132, y, 4, 4, blue);
			box(140, y + 1, 28, 2, ice);
			if (fill) box(140, y + 1, Math.ceil(28 * fill), 2, ink);
			box(x - 1, 54, 2, 7, blue);
			box(x - 19, 60, 38, 26, ink, 4);
			box(x - 17, 62, 34, 22, fill === 1 ? snow : ice);
			if (fill === 1) stamp([pine, cat, gem][i], x - [6, 7, 4][i], [65, 67, 69][i]);
			if (t >= i * 1.8 + 1.2 && t < i * 1.8 + 1.8) spark(x, 56, colors.b, 2);
		}
		const row = Math.min(2, Math.floor(t / 1.8));
		const left = 140 + 28 * progress(t - row * 1.8, 0, 1.2);
		const top = 25 + 7 * row;
		agent(colors, t, left + 17, top - 14);
		stamp(pencil, left, top - 11);
	}

	function worker(t: number, colors: Colors) {
		box(88, 21, 124, 53, ink, 8);
		box(91, 24, 118, 5, blue);
		for (let i = 0; i < 3; i++) box(94 + i * 4, 26, 2, 1, snow);
		box(155, 31, 54, 40, ice);
		box(155, 60, 54, 11, snow);
		if (t >= 1.6) tree(px, 183, 62, t, 1.6, colors.b);
		stamp(cat, 165, 50);
		box(138, 74, 24, 6, blue, 6);
		box(125, 80, 50, 3, ink, 6);
		for (let row = 0; row < 7; row++) {
			const left = 97 + [0, 6, 12, 6, 12, 6, 0][row];
			const width = [39, 28, 34, 21, 27, 36, 19][row];
			const fill = progress(t, row * 0.75, row * 0.75 + 0.65);
			const end = Math.round(width * fill);
			if (end) box(left, 35 + 5 * row, end, 2, row % 2 ? ice : blue);
			if (end > 10) box(left + 7, 35 + 5 * row, 3, 2, ink);
			if (fill > 0 && fill < 1) box(left + end, 34 + 5 * row, 2, 4, snow);
		}
		agent(colors, t, 72, 52);
		box(57, 63, 30, 6, ink, 8);
		for (let i = 0; i < 6; i++) box(59 + 4 * i, 61 + Math.round(Math.sin(t * 12 + i)), 3, 3, i % 2 ? ice : snow, 6);
	}

	function building(t: number, colors: Colors) {
		for (const [i, {x, y}] of islands.entries()) {
			const start = i * 2;
			for (let j = -4; j <= 4; j++) box(x + j * 7, y + 2, 4, 1, ice);
			terrain(px, i, x, y, t, start, colors.b);
			if (t >= start + 1) tree(px, x - 23, y, t, start + 1, colors.b);
			if (i === 2 && t >= 5.6) flag(px, 254, 47, 25);
		}
		const {x, y} = fly(construction, t);
		agent(colors, t, x, y, fly(construction, t - 0.25));
		box(x - 6, y + 10, 10, 6, blue, 8);
		box(x - 6, y + 9, 10, 2, snow, 8);
	}

	/** The model artist draws the reference. Only the modeller builds and turns the solid figure. */
	const piece = new Matrix4();
	const turn = new Matrix4();
	function model(t: number, colors: Colors, concept: boolean) {
		const center = concept ? 150 : 99;
		box(center - 26, 25, 52, 45, ink, 4);
		box(center - 24, 27, 48, 41, snow);
		for (let i = -2; i <= 2; i++) box(center + i * 9, 27, 1, 41, ice);
		for (let i = -2; i <= 2; i++) box(center - 24, 47 + i * 9, 48, 1, ice);
		const palette: Colors = {k: ink, w: snow, i: ice, b: blue};
		for (const run of cat) {
			if (concept && run.y > t * 2.5) continue;
			box(center - 15 + run.x * 2, 36 + run.y * 2, 2 * run.width, 2, palette[run.color]);
		}
		if (concept) {
			const x = center + 14 * Math.sin(Math.min(t, 4.8) * 8) + 14 * progress(t, 4.8, 5.3);
			const y = 36 + Math.min(24, t * 5);
			agent(colors, t, x + 14, y - 20);
			stamp(pencil, x, y - 12);
			return;
		}
		const angle = Math.PI * (1 - Math.cos(Math.PI * progress(t, 2.4, 5.8)));
		turn.makeRotationY(angle);
		turn.setPosition(185, 36, -6);
		box(155, 68, 48, 4, ink, 24);
		box(155, 67, 48, 2, ice, 24);
		for (const run of cat) {
			const at = (11 - run.y) * 0.2;
			if (t < at) continue;
			const lift = 5 * (1 - progress(t, at, at + 0.15));
			piece.makeScale(run.width * 3, 3, 12);
			piece.setPosition((run.x + run.width / 2 - 7.5) * 3, (11.5 - run.y) * 3 + lift, 0);
			px.place(piece.premultiply(turn), palette[run.color]);
		}
		agent(colors, t, 234, 41);
		if (t < 2.4) {
			const u = (t * 5) % 1;
			box(226 - 43 * u, 49 + (12 - Math.floor(t * 5) * 3) * u, 3, 3, colors.b, 4);
		}
	}

	/** The reviewer plays through the level. For the demo the builder films the same run. */
	function gameplay(t: number, colors: Colors, recording: boolean) {
		for (const [i, {x, y}] of islands.entries()) {
			terrain(px, i, x, y, t, -2, blue);
			tree(px, x - 23, y, t, -2, blue);
		}
		flag(px, 262, 47, 25);
		level(px, t, gems, 0);
		if (t >= 5.4) stamp(cat, 240, 59);
		const {x, y} = fly(play, t);
		if (recording) {
			for (const left of [6, 292]) {
				for (const top of [4, 94]) {
					box(left, top === 4 ? top : top - 9, 2, 11, ink);
					box(left === 6 ? left : left - 11, top, 13, 2, ink);
				}
			}
			box(271, 10, 7, 7, ink);
			box(272, 11, 5, 5, Math.floor(t * 2) % 2 ? ice : blue);
			agent(colors, t, x - 22, 16, {x: fly(play, t - 0.25).x - 22, y: 16});
			stamp(camera, x - 30, 23);
		} else {
			agent(colors, t, x, y, fly(play, t - 0.25));
			stamp(pad, x - 7, y + 7);
		}
	}

	return {
		draw(stage: BuildActivity["stage"], mark: keyof typeof marks | undefined, running: boolean) {
			const colors = {w: snow, ...(mark ? marks[mark] : plain)};
			// Each loop holds its last pose for a beat. Time never advances the project.
			const still = stage === "concept" || stage === "references" ? 5.2 : 3;
			const t = running ? Math.min(6, (frame++ % (6.6 * fps)) / fps) : still;
			px.clear();
			switch (stage) {
				case "analysis":
				case "analysis_review":
					market(t, colors, stage === "analysis_review");
					break;
				case "references":
				case "references_review":
					pictures(t, colors, stage === "references_review");
					break;
				case "planning":
					planning(t, colors);
					break;
				case "worker":
					worker(t, colors);
					break;
				case "building":
					building(t, colors);
					break;
				case "concept":
				case "assets":
					model(t, colors, stage === "concept");
					break;
				case "review":
				case "demo":
					gameplay(t, colors, stage === "demo");
					break;
			}
			px.render();
		},
		dispose: px.dispose,
	};
}

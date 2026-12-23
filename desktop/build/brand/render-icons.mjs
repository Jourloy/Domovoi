#!/usr/bin/env node

// Rasterises the line mark in build/brand into the app's icons: build/icon.png, build/icon.ico, build/icon-mac.png, build/tray.png, build/tray@2x.png and src/ui/mark.svg.
// Each size takes the drawing meant for it (00.md 9.5): up to 28 px the 32 drawing (16 px and below the 16 one), 29-63 px the 40 one, from 64 px the master.
// The five SVGs come from geometry.json through the monorepo's generator; never edit them by hand. From monorepo-frontend:
//   node packages/00/scripts/line-marks/export.mjs <Domovoi>/build/brand/geometry.json <Domovoi>/build/brand
// Then: node build/brand/render-icons.mjs <path to monorepo-frontend> (sharp is taken from its node_modules).
import {createRequire} from "node:module";
import {readFileSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";

const monorepo = process.argv[2];
if (!monorepo) throw new Error("usage: node build/brand/render-icons.mjs <path to monorepo-frontend>");
const sharp = createRequire(resolve(monorepo, "package.json"))("sharp");

const root = new URL("../../", import.meta.url);
const TILE = "#1E1E22";
const STROKE = "#A6B3F8";

function drawing(name) {
	const svg = readFileSync(new URL(`build/brand/${name}.svg`, root), "utf8");
	const d = svg.match(/<path d="([^"]+)"/)[1];
	const strokeWidth = Number(svg.match(/stroke-width="([\d.]+)"/)[1]);
	const size = Number(svg.match(/viewBox="0 0 (\d+) \1"/)[1]);
	return {d, strokeWidth, size};
}

const forSize = px => drawing(px <= 16 ? "favicon-16" : px <= 28 ? "favicon-32" : px <= 63 ? "mark-40" : "mark-on-ink");

const path = ({d, strokeWidth}) =>
	`<path d="${d}" fill="none" stroke="${STROKE}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round"/>`;

// The mark on a rounded dark tile, as the app icon has always been; the drawn line, stroke included, takes `inner` of the tile.
// Masters keep a margin in their box and small drawings fill it, so the fit goes by the line itself, not the box.
// `pad` insets the tile in its square (both in units of a 100 square), for the macOS grid.
function tileSvg(px, {inner = 0.62, pad = 0, rx = 22} = {}) {
	const side = 100 - 2 * pad;
	const m = forSize((px * side * inner) / 100);
	const nums = m.d.match(/[\d.]+/g).map(Number);
	const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
	const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((v, i) => v + (i % 2 ? 1 : -1) * m.strokeWidth / 2);
	const k = (side * inner) / Math.max(x1 - x0, y1 - y0);
	const tx = 50 - ((x0 + x1) / 2) * k, ty = 50 - ((y0 + y1) / 2) * k;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="${pad}" y="${pad}" width="${side}" height="${side}" rx="${rx}" fill="${TILE}"/><g transform="translate(${+tx.toFixed(2)} ${+ty.toFixed(2)}) scale(${+k.toFixed(4)})">${path(m)}</g></svg>`;
}

// The tray takes the bare mark on a transparent square.
function bareSvg(px) {
	const m = forSize(px);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${m.size} ${m.size}">${path(m)}</svg>`;
}

// Drawn large and scaled down, so the edges stay clean.
const png = (svg, px) =>
	sharp(Buffer.from(svg), {density: 72 * 12})
		.resize(px, px)
		.png()
		.toBuffer();

function ico(images) {
	const header = Buffer.alloc(6 + images.length * 16);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(images.length, 4);
	let offset = header.length;
	images.forEach(({px, data}, i) => {
		const e = 6 + i * 16;
		header.writeUInt8(px % 256, e);
		header.writeUInt8(px % 256, e + 1);
		header.writeUInt16LE(1, e + 4);
		header.writeUInt16LE(32, e + 6);
		header.writeUInt32LE(data.length, e + 8);
		header.writeUInt32LE(offset, e + 12);
		offset += data.length;
	});
	return Buffer.concat([header, ...images.map(i => i.data)]);
}

writeFileSync(new URL("build/icon.png", root), await png(tileSvg(512), 512));

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoImages = await Promise.all(icoSizes.map(async px => ({px, data: await png(tileSvg(px), px)})));
writeFileSync(new URL("build/icon.ico", root), ico(icoImages));

// macOS grid: on a 1024 canvas the tile is 824 with 100 around it and a 185 corner, so the icon matches the other apps in the Dock.
writeFileSync(new URL("build/icon-mac.png", root), await png(tileSvg(1024, {pad: (100 / 1024) * 100, rx: (185 / 1024) * 100}), 1024));

writeFileSync(new URL("build/tray.png", root), await png(bareSvg(32), 32));
writeFileSync(new URL("build/tray@2x.png", root), await png(bareSvg(64), 64));

// The sidebar shows the mark at 34 px, so it takes the 40 drawing.
writeFileSync(new URL("src/ui/mark.svg", root), tileSvg(34) + "\n");

console.log("Wrote build/icon.png, build/icon.ico, build/icon-mac.png, build/tray.png, build/tray@2x.png and src/ui/mark.svg.");

// From the five line-mark SVGs of a product (export.mjs) to everything a site needs around them (00.md section 9.5):
//   writeFaviconSet   favicon.ico, favicon.svg, favicon-NxN.png, apple-touch-icon.png, icon-192/512 and the maskable pair
//   writeBrandPack    <slug>-mark-512/1024/4096, <slug>-mark-on-ink-1024/4096, <slug>-avatar-paper/ink-2048, <slug>-mark.svg
//   writeOgCard       og.png, 1200x630, product name in Lora, one line of Geist, the mark in the signature colour
//   manifestIcons, manifestColors   the "icons" array and the colours for site.webmanifest / app/manifest.ts
//
// product: {slug, name, paper, ink, ogTitle, ogTagline, headingFont, themeColor}; every field is optional except slug (see PRODUCT).
// brandDir: the folder with mark.svg, mark-40.svg, favicon-32.svg, favicon-16.svg, mark-on-ink.svg (apps/<slug>/assets-src/brand).
import {createRequire} from "node:module";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const here = path.dirname(fileURLToPath(import.meta.url));
const transparent = {r: 0, g: 0, b: 0, alpha: 0};

/** Defaults from 00.md: ground, the ink panel (section 20.4), text, secondary text and the surface of a card. */
const PRODUCT = {
	paper: "#F5F5F2",
	ink: "#1C1D1C",
	text: "#181918",
	muted: "#696B66",
	surface: "#FAFAF7",
	headingFont: "lora",
};

const withDefaults = product => {
	const p = {...PRODUCT, ...product};
	if (!p.slug) throw new Error("product.slug is required");
	return {name: p.slug, ogTitle: p.name ?? p.slug, ogTagline: "", themeColor: p.paper, ...p};
};

const readSvg = (brandDir, name) => readFile(path.join(brandDir, name), "utf8");

/**
 * Rasterises an SVG to a square PNG buffer of `size` px. It is rendered at 4x (at least 1024, at most 4096) and reduced, so small
 * edges stay clean. `scale` is the share of the square the drawing takes (the rest is padding); the mark keeps its own margin
 * inside the viewBox on top of that. An opaque `ground` gives a PNG with no alpha channel.
 */
async function raster(svg, size, {scale = 1, ground} = {}) {
	const viewBox = Number(svg.match(/viewBox="0 0 ([\d.]+) \1"/)?.[1]);
	if (!viewBox) throw new Error("Unexpected SVG: no square viewBox");
	const inner = Math.round(size * scale);
	const renderSize = Math.min(Math.max(inner * 4, 1024), 4096);
	const mark = await sharp(Buffer.from(svg), {density: (renderSize / viewBox) * 72})
		.resize(inner, inner, {fit: "contain", background: transparent})
		.png()
		.toBuffer();
	return {png: await place(mark, inner, size, ground), mark, inner};
}

async function place(mark, inner, size, ground) {
	const edge = Math.floor((size - inner) / 2);
	const framed = sharp(mark).extend({
		top: edge,
		bottom: size - inner - edge,
		left: edge,
		right: size - inner - edge,
		background: ground ?? transparent,
	});
	return (ground ? framed.flatten({background: ground}) : framed).png({compressionLevel: 9}).toBuffer();
}

/** A drawing on an opaque ground that must survive a circular crop: no inked pixel farther than 40% of the side from the centre. */
async function tile(svg, size, ground, scale) {
	const {png, mark, inner} = await raster(svg, size, {scale, ground});
	const {data, info} = await sharp(mark).ensureAlpha().raw().toBuffer({resolveWithObject: true});
	let far = 0;
	for (let y = 0; y < info.height; y++)
		for (let x = 0; x < info.width; x++)
			if (data[(y * info.width + x) * 4 + 3] > 8)
				far = Math.max(far, Math.hypot(x - inner / 2, y - inner / 2));
	if (far > 0.4 * size) throw new Error(`The mark leaves the safe circle (${(far / size).toFixed(3)} > 0.4); lower the scale`);
	return png;
}

// ICO frames are bottom-up BGRA DIBs with a transparency mask, readable by every old and new reader.
async function encodeDib(png, size) {
	const pixels = await sharp(png).toColourspace("srgb").ensureAlpha().raw().toBuffer();
	const maskStride = Math.ceil(size / 32) * 4;
	const pixelBytes = size * size * 4;
	const bytes = Buffer.alloc(40 + pixelBytes + maskStride * size);
	bytes.writeUInt32LE(40, 0);
	bytes.writeInt32LE(size, 4);
	bytes.writeInt32LE(size * 2, 8);
	bytes.writeUInt16LE(1, 12);
	bytes.writeUInt16LE(32, 14);
	bytes.writeUInt32LE(pixelBytes + maskStride * size, 20);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const from = (y * size + x) * 4;
			const row = size - y - 1;
			const to = 40 + (row * size + x) * 4;
			bytes[to] = pixels[from + 2];
			bytes[to + 1] = pixels[from + 1];
			bytes[to + 2] = pixels[from];
			bytes[to + 3] = pixels[from + 3];
			if (pixels[from + 3] < 128) bytes[40 + pixelBytes + row * maskStride + Math.floor(x / 8)] |= 0x80 >> (x % 8);
		}
	}
	return bytes;
}

function encodeIco(frames) {
	const header = Buffer.alloc(6 + frames.length * 16);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(frames.length, 4);
	let offset = header.length;
	frames.forEach(({size, data}, index) => {
		const entry = 6 + index * 16;
		header[entry] = size === 256 ? 0 : size;
		header[entry + 1] = size === 256 ? 0 : size;
		header.writeUInt16LE(1, entry + 4);
		header.writeUInt16LE(32, entry + 6);
		header.writeUInt32LE(data.length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		offset += data.length;
	});
	return Buffer.concat([header, ...frames.map(frame => frame.data)]);
}

const write = async (dir, files) => {
	await mkdir(dir, {recursive: true});
	for (const [name, data] of Object.entries(files)) await writeFile(path.join(dir, name), data);
	return Object.keys(files);
};

/**
 * The favicon set, into `outDir`: favicon.ico (16, 32, 48), favicon.svg, favicon-16x16/32x32/48x48/96x96.png, apple-touch-icon.png,
 * icon-192/512.png (opaque, on the paper of the product with 16% padding, so a dark mark stays visible on any launcher), icon-maskable-192/512.png. Small sizes come from the dedicated small drawings; 96 and up from the master.
 * Returns the written file names.
 */
export async function writeFaviconSet(brandDir, outDir, product) {
	const p = withDefaults(product);
	const [master, mark40, fav32, fav16] = await Promise.all(
		["mark.svg", "mark-40.svg", "favicon-32.svg", "favicon-16.svg"].map(name => readSvg(brandDir, name))
	);
	const small = {16: fav16, 32: fav32, 48: mark40};
	const png = async (svg, size) => (await raster(svg, size)).png;
	const files = {"favicon.svg": fav32};
	for (const [size, svg] of Object.entries(small)) files[`favicon-${size}x${size}.png`] = await png(svg, Number(size));
	files["favicon-96x96.png"] = await png(master, 96);
	files["favicon.ico"] = encodeIco(
		await Promise.all(
			[16, 32, 48].map(async size => ({size, data: await encodeDib(files[`favicon-${size}x${size}.png`], size)}))
		)
	);
	files["apple-touch-icon.png"] = (await raster(master, 180, {scale: 0.64, ground: p.paper})).png;
	for (const size of [192, 512]) {
		files[`icon-${size}.png`] = (await raster(master, size, {scale: 0.68, ground: p.paper})).png;
		files[`icon-maskable-${size}.png`] = await tile(master, size, p.paper, 0.62);
	}
	return write(outDir, files);
}

/**
 * The high-resolution pack into `outDir`: <slug>-mark-512/1024/4096.png (signature on paper, transparent),
 * <slug>-mark-on-ink-1024/4096.png (signature on ink, transparent), <slug>-avatar-paper-2048.png and <slug>-avatar-ink-2048.png
 * (opaque squares for round avatars) and <slug>-mark.svg. Returns the written file names.
 */
export async function writeBrandPack(brandDir, outDir, product) {
	const p = withDefaults(product);
	const [master, onInk] = await Promise.all(["mark.svg", "mark-on-ink.svg"].map(name => readSvg(brandDir, name)));
	const files = {[`${p.slug}-mark.svg`]: master};
	for (const size of [512, 1024, 4096]) files[`${p.slug}-mark-${size}.png`] = (await raster(master, size)).png;
	for (const size of [1024, 4096]) files[`${p.slug}-mark-on-ink-${size}.png`] = (await raster(onInk, size)).png;
	files[`${p.slug}-avatar-paper-2048.png`] = await tile(master, 2048, p.paper, 0.58);
	files[`${p.slug}-avatar-ink-2048.png`] = await tile(onInk, 2048, p.ink, 0.58);
	return write(outDir, files);
}

/** The "icons" array of a web manifest; `base` is the URL folder the favicon set is served from ("/" for public/). */
export function manifestIcons(base = "/") {
	const icon = (name, size, purpose) => ({src: `${base}${name}`, sizes: `${size}x${size}`, type: "image/png", purpose});
	return [
		icon("icon-192.png", 192, "any"),
		icon("icon-512.png", 512, "any"),
		icon("icon-maskable-192.png", 192, "maskable"),
		icon("icon-maskable-512.png", 512, "maskable"),
	];
}

/** theme_color and background_color of a web manifest: the paper of the product unless it names a theme colour. */
export function manifestColors(product) {
	const p = withDefaults(product);
	return {theme_color: p.themeColor, background_color: p.paper};
}

/** Fonts of the card: static instances of the 00 variable fonts with Latin and Cyrillic (see fonts/). Satori reads no woff2 or variable fonts. */
const fontFile = name => readFile(path.join(here, "fonts", name));

/**
 * The Open Graph card, 1200x630, to the file `outFile`: a window on the paper of the product (frame 2 px in the text colour, hard shadow 8 px, section 20.6),
 * the mark in the signature colour on the left, the title (Lora 700, `headingFont: "geist"` for Geist 600) and one line of Geist
 * 400 on the right. No label above the title, no full stop. Rendered by satori of next/og with the font files embedded.
 */
export async function writeOgCard(brandDir, outFile, product) {
	const p = withDefaults(product);
	const geist = p.headingFont === "geist";
	const [{ImageResponse}, display, body, master] = await Promise.all([
		Promise.resolve(require("next/dist/compiled/@vercel/og/index.node.js")),
		fontFile(geist ? "Geist-600.ttf" : "Lora-700.ttf"),
		fontFile("Geist-400.ttf"),
		raster(await readSvg(brandDir, "mark.svg"), 560),
	]);
	const h = (type, style, children) => ({type, props: {style: {display: "flex", ...style}, children}});
	const titleSize = Math.max(72, Math.min(112, Math.floor(560 / (p.ogTitle.length * 0.6))));
	const mark = {type: "img", props: {src: `data:image/png;base64,${master.png.toString("base64")}`, width: 280, height: 280}};
	const text = h("div", {flexDirection: "column", maxWidth: 620, gap: 28}, [
		h("div", {fontFamily: "Display", fontWeight: geist ? 600 : 700, fontSize: titleSize, lineHeight: 1.1, letterSpacing: "-0.025em", color: p.text}, p.ogTitle),
		...(p.ogTagline ? [h("div", {fontFamily: "Body", fontWeight: 400, fontSize: 36, lineHeight: 1.4, textWrap: "balance", color: p.muted}, p.ogTagline)] : []),
	]);
	const card = h(
		"div",
		{flex: 1, alignItems: "center", justifyContent: "center", gap: 64, padding: "0 64px", background: p.surface, border: `2px solid ${p.text}`, boxShadow: `8px 8px 0 ${p.text}`, marginRight: 8, marginBottom: 8},
		[mark, text]
	);
	const response = new ImageResponse(h("div", {width: 1200, height: 630, padding: 64, background: p.paper}, [card]), {
		width: 1200,
		height: 630,
		fonts: [
			{name: "Display", data: display, weight: geist ? 600 : 700, style: "normal"},
			{name: "Body", data: body, weight: 400, style: "normal"},
		],
	});
	const png = await sharp(Buffer.from(await response.arrayBuffer())).flatten({background: p.paper}).png({compressionLevel: 9}).toBuffer();
	await mkdir(path.dirname(outFile), {recursive: true});
	await writeFile(outFile, png);
	return [path.basename(outFile)];
}

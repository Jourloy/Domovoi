#!/usr/bin/env node
// Static line marks of a product (00.md section 9.5): reads the geometry of the product and writes five SVG files.
//
//   node packages/00/scripts/line-marks/export.mjs <geometry.json> <outDir> [product]
//
// <geometry.json>  the geometry file of the product (apps/<slug>/assets-src/brand/geometry.json): view, stroke, unit160, sizes and
//                  products.<name> with sig, sigInk, built, parts and the per-size simplifications under `small`.
// <outDir>         where the files go. A file with several products and no [product] writes to <outDir>/<name>/ for each.
//
// Files: mark.svg (160 master), mark-40.svg, favicon-32.svg, favicon-16.svg (dedicated simplified drawings that fill their box and
// swap the colour on a dark browser theme) and mark-on-ink.svg (the 160 master in the on-ink signature).
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {svg} from "./render.mjs";

/** The ground of the 00 ink panel; only named in the comment of mark-on-ink.svg. */
const INK_PANEL = "#1C1D1C";

const XML = s => `<?xml version="1.0" encoding="UTF-8"?>\n${s}\n`;

/** Everything the five files are made of, for one product of a geometry file. */
export function exportMarks(G, name) {
	const P = G.products[name];
	if (!P) throw new Error(`geometry has no product "${name}"`);
	const view = {yaw: G.view.yaw, pitch: G.view.pitch};
	const unit = G.unit160;

	// Which options a size takes: 160, 80 and 40 keep the family module; 32 and 16 are dedicated drawings that fill their box.
	const optsFor = size => {
		const S = G.sizes[String(size)] || G.sizes["160"];
		const small = P.small && P.small[String(size)];
		const o = {
			size,
			ratio: S.ratio,
			minPx: S.minPx,
			view,
			filter: small ? {drop: small.drop, silhouette: small.silhouette, keep: small.keep} : null,
		};
		if (!S.fill) o.unit160 = unit;
		return o;
	};
	const partsFor = size => {
		const small = P.small && P.small[String(size)];
		return (small && small.parts) || P.parts;
	};
	const mark = (size, {color, comment}) =>
		svg(partsFor(size), {...optsFor(size), color, title: `${name}: знак`, ns: true, comment});

	// The favicon carries the dark-theme swap: the stroke is a style rule, not an attribute.
	const favicon = size => {
		const dropped =
			(P.small && P.small[String(size)] && P.small[String(size)].dropped) || "no simplification";
		const s = svg(partsFor(size), {
			...optsFor(size),
			color: P.sig,
			ns: true,
			title: `${name}: фавикон ${size}`,
			comment: `${name} favicon ${size}: dedicated simplified version, stroke ${size === 32 ? 3 : 2} px, fills its box. ${dropped}. Stroke ${P.sig}, ${P.sigInk} on a dark browser theme`,
		});
		return s
			.replace(
				"<path ",
				`<style>path{stroke:${P.sig}}@media (prefers-color-scheme:dark){path{stroke:${P.sigInk}}}</style><path `
			)
			.replace(` stroke="${P.sig}"`, "");
	};

	const files = {};
	files["mark.svg"] = mark(160, {
		color: P.sig,
		comment: `${name} master 160: one line, stroke 160/14, round joins and caps, true isometric ${G.view.yaw}/${G.view.pitch}, module ${unit} px. ${P.built}. Stroke ${P.sig}, no fill, transparent`,
	});
	files["mark-40.svg"] = mark(40, {
		color: P.sig,
		comment: `${name} master 40: same drawing at the same module, stroke 3 px (not thinner). Stroke ${P.sig}`,
	});
	files["mark-on-ink.svg"] = mark(160, {
		color: P.sigInk,
		comment: `${name} on ink: stroke ${P.sigInk}. Place on ${INK_PANEL}`,
	});
	files["favicon-32.svg"] = favicon(32);
	files["favicon-16.svg"] = favicon(16);
	return Object.fromEntries(Object.entries(files).map(([file, text]) => [file, XML(text)]));
}

function main(argv) {
	const [geometryPath, outDir, only] = argv;
	if (!geometryPath || !outDir) {
		console.error("usage: node export.mjs <geometry.json> <outDir> [product]");
		process.exit(2);
	}
	const G = JSON.parse(readFileSync(geometryPath, "utf8"));
	const names = only ? [only] : Object.keys(G.products);
	for (const name of names) {
		const dir = names.length === 1 ? outDir : path.join(outDir, name);
		mkdirSync(dir, {recursive: true});
		for (const [file, text] of Object.entries(exportMarks(G, name)))
			writeFileSync(path.join(dir, file), text);
		console.log(`${name}: wrote 5 files to ${dir}`);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
	main(process.argv.slice(2));

/*
 * The texts of the site and their translations in locales/. The English text is the key.
 *   npm run texts           adds new texts to every language with an empty translation and removes the ones no longer used
 *   npm run texts -- list   prints the texts with the places they are used in
 */
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import ts from "typescript";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const locales = path.join(root, "locales");
export const translated = ["ru", "es", "pt-BR", "zh", "de", "fr"];
export const readLocale = language => JSON.parse(fs.readFileSync(path.join(locales, `${language}.json`), "utf8"));

function* sources(folder, extension) {
	for (const entry of fs.readdirSync(folder, {withFileTypes: true})) {
		const file = path.join(folder, entry.name);
		if (entry.isDirectory()) yield* sources(file, extension);
		else if (extension.test(entry.name)) yield file;
	}
}

/** Calls of t, rich and count with their text written in place. A text in a variable has to be named here some other way. */
function inSite(add) {
	const strings = node => {
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
		if (ts.isConditionalExpression(node)) return [...strings(node.whenTrue), ...strings(node.whenFalse)];
		return [];
	};
	for (const folder of ["app", "components", "lib"])
		for (const file of sources(path.join(root, folder), /\.tsx?$/)) {
			const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
			const visit = node => {
				if (ts.isCallExpression(node)) {
					const name = node.expression.getText();
					const place = () => `${path.relative(root, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
					if (name === "t" || name === "rich") for (const text of strings(node.arguments[0])) add(text, place());
					if (name === "count" && node.arguments[1] && ts.isArrayLiteralExpression(node.arguments[1])) {
						const [one, other] = node.arguments[1].elements.flatMap(strings);
						add(`{n} ${one}|{n} ${other}`, place());
					}
				}
				ts.forEachChild(node, visit);
			};
			visit(source);
		}
}

/** What the API and the app say in words of their own: refusals (`E` in lib.rs), notes, the lists of metrics and criteria. */
function inApi(add) {
	const api = path.join(root, "..", "backend", "src");
	const silent = new Set(["connector.rs", "connector_tools.rs", "main.rs", "mcp.rs", "oauth.rs", "rules.rs", "secrets.rs", "telegram.rs", "waiting.rs"]);
	for (const file of sources(api, /\.rs$/)) {
		const code = fs.readFileSync(file, "utf8").split("#[cfg(test)]")[0].replace(/^\s*\/\/.*$/gm, "");
		const place = `backend/src/${path.relative(api, file)}`;
		for (const [, prefix, raw] of code.matchAll(/(E::(?:Bad|Conflict|NotFound|Limit)\(\s*|)"((?:[^"\\]|\\[\s\S])*)"/g)) {
			const text = raw.replace(/\\\n\s*/g, "").replace(/\\"/g, '"');
			if (prefix || (!silent.has(path.relative(api, file)) && /^[A-Z][^{}<>]* [^{}<>]*[.!?]$/.test(text))) add(text, place);
		}
	}
	// Releases and test builds carry notes of the app.
	for (const file of ["shipping.js", "test-builds.js", "parcels.js", "peers.js"])
		for (const [, text] of fs.readFileSync(path.join(root, "..", "desktop", "src", file), "utf8").matchAll(/(?:note: |new Error\()'([^']+)'/g))
			add(text, `desktop/src/${file}`);
	const criteria = JSON.parse(fs.readFileSync(path.join(api, "criteria.json"), "utf8"));
	for (const [kind, list] of Object.entries(criteria)) for (const {name} of list) add(name, `backend/src/criteria.json (${kind})`);
	for (const [type, metrics] of Object.entries(JSON.parse(fs.readFileSync(path.join(api, "measures.json"), "utf8"))))
		for (const metric of metrics) add(metric.name, `backend/src/measures.json (${type})`);
}

/** Every text with the places it is used in. */
export function collect() {
	const texts = new Map();
	const add = (text, place) => {
		if (!/\p{L}/u.test(text.replace(/\{\w+\}|<\/?\w+>/g, ""))) return;
		if (!texts.has(text)) texts.set(text, []);
		texts.get(text).push(place);
	};
	inSite(add);
	inApi(add);
	return new Map([...texts].sort(([a], [b]) => (a < b ? -1 : 1)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const texts = collect();
	if (process.argv[2] === "list") for (const [text, places] of texts) console.log(`${JSON.stringify(text)}\t${places.join(" ")}`);
	else
		for (const language of translated) {
			const old = readLocale(language);
			const next = Object.fromEntries([...texts.keys()].map(text => [text, old[text] ?? ""]));
			fs.writeFileSync(path.join(locales, `${language}.json`), `${JSON.stringify(next, null, "\t")}\n`);
			console.log(`${language}: ${Object.values(next).filter(text => !text).length} to translate of ${texts.size}`);
		}
}

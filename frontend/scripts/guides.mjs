/*
 * The documentation for AI agents in public/: llms.txt and docs/. The guides are written by hand, docs/tools/ and docs/api/ are made
 * here from the lists of tools in the code and from docs/api.md of the repository.
 *   npm run guides
 */
import fs from "node:fs";
import {createRequire} from "node:module";
import path from "node:path";
import {fileURLToPath} from "node:url";

const repository = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const open = path.join(repository, "frontend", "public");
const require = createRequire(import.meta.url);
const read = file => fs.readFileSync(path.join(repository, file), "utf8");

/* ---------- Tools ---------- */

/** As `described` in backend/src/connector_tools.rs puts them together. */
function connectorTools() {
	const {args: common, tools} = JSON.parse(read("backend/src/connector.json"));
	return tools.map(({name, about, reads, destroys, needs = [], args = {}}) => ({
		name,
		description: about,
		inputSchema: {
			properties: Object.fromEntries(
				Object.entries(args).map(([arg, own]) => [arg, {...common[arg], ...(typeof own === "string" ? {description: own} : own)}]),
			),
			required: needs,
		},
		annotations: {readOnlyHint: Boolean(reads), destructiveHint: Boolean(destroys)},
	}));
}

const assistantTools = () => require("../../desktop/assistant/main.js").LIST;

function desktopTools() {
	const {TOOLS, describe} = require("../../desktop/src/mcp.js");
	const {COMMANDS} = require("../../desktop/src/commands.js");
	return Object.entries(TOOLS).map(([name, tool]) => describe(name, tool, COMMANDS[tool.command]));
}

function kind({type, items, enum: choice, minimum, maximum}) {
	if (choice) return `one of ${choice.map(value => `\`${value}\``).join(", ")}`;
	if (type === "array") return items.properties ? `array of objects \`${JSON.stringify(items)}\`` : "array of strings";
	const range = [minimum === undefined ? "" : `from ${minimum}`, maximum === undefined ? "" : `to ${maximum}`].filter(Boolean).join(" ");
	return range ? `${type} ${range}` : type;
}

function toolPage(title, guide, tools) {
	const list = tools.map(({name, description, inputSchema: {properties, required}, annotations}) => {
		const does = annotations.readOnlyHint ? "Only reads." : annotations.destructiveHint ? "Changes or removes what was there." : "Writes.";
		const args = Object.entries(properties).map(
			([arg, schema]) => `- \`${arg}\` (${kind(schema)}${required.includes(arg) ? ", required" : ""})${schema.description ? `: ${schema.description}` : ""}`,
		);
		return [`## ${name}`, `${description} ${does}`, args.length ? args.join("\n") : "No arguments."].join("\n\n");
	});
	return `# ${title}\n\nHow to connect and what to keep to: [${guide}](/docs/${guide}). Once connected, \`tools/list\` has the same with full JSON Schemas.\n\n${list.join("\n\n")}\n`;
}

/* ---------- The API ---------- */

/** Who signs in and how is written by hand in docs/api.md of the site; the rest here is for the site and the desktop app alone. */
const LEFT_OUT = ["Who is calling", "Signing in the tray app", "Admin pages", "Your own server", "Service routes"];

const apiPages = () =>
	read("docs/api.md")
		.split(/^## /m)
		.slice(1)
		.map(section => [section.slice(0, section.indexOf("\n")), section.slice(section.indexOf("\n")).trim()])
		.filter(([title]) => !LEFT_OUT.includes(title))
		.map(([title, text]) => [
			`docs/api/${title.toLowerCase().replace(/\W+/g, "-")}.md`,
			`# ${title}\n\nA part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with \`/api/v1\`. A name in quotes, such as "Statuses", is another part or a heading in one.\n\n${text.replace(
				/\]\((?!#|https?:|attachment:)([^)\s]+)\)/g,
				(_, link) => `](${new URL(link, "https://raw.githubusercontent.com/Jourloy/Domovoi/main/docs/")})`,
			)}\n`,
		]);

/** Path in public/ → text. */
export const made = () =>
	new Map([
		["docs/tools/connector.md", toolPage("Tools of the connector", "connector.md", connectorTools())],
		["docs/tools/assistant-app.md", toolPage("Tools of the app for assistants", "assistant-app.md", assistantTools())],
		["docs/tools/desktop-app.md", toolPage("Tools of the desktop app", "desktop-app.md", desktopTools())],
		...apiPages(),
	]);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	for (const folder of ["docs/tools", "docs/api"]) {
		fs.rmSync(path.join(open, folder), {recursive: true, force: true});
		fs.mkdirSync(path.join(open, folder), {recursive: true});
	}
	for (const [file, text] of made()) fs.writeFileSync(path.join(open, file), text);
	console.log(`${made().size} pages`);
}

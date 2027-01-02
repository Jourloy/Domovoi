import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {config} from "../proxy.ts";
import {made, open} from "../scripts/guides.mjs";

const pages = ["llms.txt", ...fs.readdirSync(path.join(open, "docs"), {recursive: true}).filter(file => file.endsWith(".md")).map(file => `docs/${file}`)];
const text = file => fs.readFileSync(path.join(open, file), "utf8");

test("the tools and the API for AI agents are as in the code and in docs/api.md", () => {
	const expected = made();
	assert.deepEqual(pages.filter(file => /^docs\/(tools|api)\//.test(file)).sort(), [...expected.keys()].sort(), "npm run guides");
	assert.deepEqual([...expected].filter(([file, page]) => text(file) !== page).map(([file]) => file), [], "npm run guides");
});

test("every page for AI agents can be reached from llms.txt, and no link is broken", () => {
	const reached = new Set(["llms.txt"]);
	for (const file of reached) for (const [, link] of text(file).matchAll(/\]\(\/([^)#]+)\)/g)) {
		assert.ok(pages.includes(link), `${file} leads to /${link}`);
		reached.add(link);
	}
	assert.deepEqual(pages.filter(file => !reached.has(file)), []);
});

test("the documentation has no language in its address", () => {
	const redirected = new RegExp(`^${config.matcher[0]}$`);
	assert.deepEqual(pages.filter(file => redirected.test(`/${file}`)), []);
	assert.ok(["/", "/login", "/w/docs", "/docsy", "/w/acme/llms.txt"].every(address => redirected.test(address)));
});

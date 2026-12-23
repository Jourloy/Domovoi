import assert from "node:assert/strict";
import test from "node:test";
import {brief} from "../lib/brief.ts";

test("a short paragraph is shown whole", () => {
	assert.equal(brief("A game about **rugs** with a [page](https://example.com)."), null);
});

test("a long text gives its first paragraph without the markup", () => {
	assert.equal(brief("# Goal\n\nA game about **rugs**.\n\n- washing\n- drying"), "A game about rugs.");
	assert.equal(brief("## Contents\n\n- [washing](https://example.com)\n- drying"), "washing");
	assert.equal(brief("![Cover](attachment:1)\n\nA game about rugs."), "A game about rugs.");
	assert.equal(brief("a".repeat(201)), "a".repeat(201));
});

test("a text without paragraphs has nothing to preview", () => {
	assert.equal(brief("```\nnpm run dev\n```"), "");
	assert.equal(brief("![Cover](attachment:1)"), "");
});

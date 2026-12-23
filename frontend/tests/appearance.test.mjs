import assert from "node:assert/strict";
import test from "node:test";
import {api, followChanges} from "../lib/api.ts";
import {defaultAppearance, portraits, portraitSeed, squareCrop} from "../lib/appearance.ts";
import {lookOf} from "../lib/portraits.ts";

test("the original portrait follows the person and the eight presets look the same for everyone", () => {
	assert.equal(portraitSeed("anna", defaultAppearance.avatar), "anna");
	assert.equal(portraitSeed("ilya", "unknown"), "ilya");
	const looks = Object.keys(portraits).map(key => {
		const seed = portraitSeed("anna", key);
		assert.equal(seed, portraitSeed("ilya", key));
		return JSON.stringify(lookOf(seed));
	});
	assert.equal(new Set(looks).size, 8);
});

test("the avatar takes the centre of wide and tall photos without stretching", () => {
	assert.deepEqual(squareCrop(400, 200), {x: 100, y: 0, side: 200});
	assert.deepEqual(squareCrop(90, 160), {x: 0, y: 35, side: 90});
	assert.deepEqual(squareCrop(95, 95), {x: 0, y: 0, side: 95});
});

test("the API saves only the current person's appearance, separately from their name", async t => {
	const draft = {avatar: "3", theme: "waves", animated: false};
	t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.equal(url, "/api/v1/me/appearance");
		assert.equal(init.method, "PUT");
		assert.deepEqual(JSON.parse(init.body), draft);
		return Response.json(draft);
	});
	assert.deepEqual(await api.saveAppearance(draft), draft);
});

test("an appearance event refreshes portraits separately from issues, even across chunks", async t => {
	const calls = [];
	let stream;
	t.mock.method(
		globalThis,
		"fetch",
		async () =>
			new Response(
				new ReadableStream({
					start(controller) {
						stream = controller;
					},
				})
			)
	);
	const stop = followChanges(
		"demo",
		() => calls.push("issues"),
		() => calls.push("profile")
	);
	try {
		for (const chunk of ["data: changed\n\ndata: appe", "arance\n\n:\n\n"]) {
			stream.enqueue(new TextEncoder().encode(chunk));
		}
		await new Promise(resolve => setImmediate(resolve));
		assert.deepEqual(calls, ["issues", "profile"]);
	} finally {
		stop();
		stream.close();
	}
});

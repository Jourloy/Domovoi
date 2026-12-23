import assert from "node:assert/strict";
import test from "node:test";
import {api} from "../lib/api.ts";
import {canEdit, mediaKindOf, postActions, projectChannels, reactionLabel, reactionTotal, readPostHtml, safeLink, sameKinds, textLimit} from "../lib/posts.ts";

test("the length of a post is the text without markup in UTF-16 units, an entity counting as one", () => {
	assert.equal(readPostHtml("<b>Release</b> 1.2").length, 11);
	assert.equal(readPostHtml("a &lt;b&gt; &amp; &quot;c&quot;").length, 11);
	assert.equal(readPostHtml("😀").length, 2);
	assert.equal(readPostHtml("&#128512;").length, 1);
	assert.equal(readPostHtml("").length, 0);
});

test("the preview reads Telegram's tags into a tree and decodes entities", () => {
	const {nodes, error} = readPostHtml('<strong>Yes</strong> &amp; <a href="https://t.me/x?a=1&amp;b=2">link</a>\n<tg-spoiler>secret</tg-spoiler>');
	assert.equal(error, false);
	assert.deepEqual(nodes, [
		{tag: "b", children: ["Yes"]},
		" & ",
		{tag: "a", href: "https://t.me/x?a=1&b=2", children: ["link"]},
		"\n",
		{tag: "spoiler", children: ["secret"]},
	]);
	assert.deepEqual(readPostHtml("<blockquote expandable>a</blockquote>").nodes, [{tag: "blockquote", expandable: true, children: ["a"]}]);
	assert.deepEqual(readPostHtml('<span class="tg-spoiler">a</span>').nodes, [{tag: "spoiler", children: ["a"]}]);
});

test("markup the API refuses is an error, and the text stays as written", () => {
	for (const html of ["<b>a", "<b>a</i>", "<div>a</div>", "a > b", "a & b", "<a title=\"x\">a</a>", "<span>a</span>", "&nbsp;", "<b"]) {
		const read = readPostHtml(html);
		assert.equal(read.error, true, html);
		assert.deepEqual(read.nodes, [html], html);
	}
});

test("a text with media is a caption of 1024 units, otherwise up to 4096", () => {
	assert.equal(textLimit({media: []}), 4096);
	assert.equal(textLimit({media: [{attachmentId: "a", kind: "photo", spoiler: false}]}), 1024);
});

test("files go out by their type, a GIF as an animation", () => {
	assert.equal(mediaKindOf("image/png"), "photo");
	assert.equal(mediaKindOf("image/gif"), "animation");
	assert.equal(mediaKindOf("video/mp4"), "video");
	assert.equal(mediaKindOf("audio/mpeg"), "audio");
	assert.equal(mediaKindOf("application/pdf"), "document");
});

test("a published post keeps the number and the kinds of its files", () => {
	const of = (...kinds) => ({media: kinds.map((kind, index) => ({attachmentId: String(index), kind, spoiler: false}))});
	assert.equal(sameKinds(of("photo", "video"), of("photo", "video")), true);
	assert.equal(sameKinds(of("photo", "video"), of("video", "photo")), false);
	assert.equal(sameKinds(of("photo"), of("photo", "photo")), false);
});

test("people accept, return, retry and take down posts; agents only send a draft for review", () => {
	assert.deepEqual(postActions("draft", false, false), ["submit"]);
	assert.deepEqual(postActions("review", false, false), []);
	assert.deepEqual(postActions("draft", true, false), ["approve", "submit"]);
	assert.deepEqual(postActions("review", true, false), ["approve", "return"]);
	assert.deepEqual(postActions("scheduled", true, false), ["return"]);
	assert.deepEqual(postActions("failed", true, false), ["retry", "return"]);
	assert.deepEqual(postActions("failed", true, true), ["retry", "unpublish", "return"]);
	assert.deepEqual(postActions("published", true, true), ["unpublish"]);
	assert.equal(canEdit("review", false), true);
	assert.equal(canEdit("scheduled", false), false);
	assert.equal(canEdit("published", true), true);
	// An agent that may publish by itself takes an approved post back, but never approves it.
	assert.deepEqual(postActions("review", false, false, true), ["return"]);
	assert.deepEqual(postActions("published", false, true, true), ["unpublish"]);
	assert.deepEqual(postActions("failed", false, true, true), ["retry", "unpublish", "return"]);
	assert.equal(canEdit("published", false, true), true);
});

test("buttons and the preview open only web and Telegram links", () => {
	assert.equal(safeLink("https://example.com"), true);
	assert.equal(safeLink("tg://resolve?domain=x"), true);
	assert.equal(safeLink("javascript:alert(1)"), false);
	assert.equal(safeLink("//example.com"), false);
});

test("posts are asked by project and stage, and an action sends a time only to approve", async t => {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([url, init.method ?? "GET", init.body ?? null]);
		return Response.json({posts: []});
	});
	await api.posts("games", {projectId: "forest", stage: "review"});
	await api.posts("games");
	await api.postAction("games", "DOM-1", "submit");
	await api.postAction("games", "DOM-1", "approve", null);
	assert.deepEqual(calls, [
		["/api/v1/workspaces/games/posts?projectId=forest&stage=review", "GET", null],
		["/api/v1/workspaces/games/posts", "GET", null],
		["/api/v1/workspaces/games/issues/DOM-1/post/submit", "POST", null],
		["/api/v1/workspaces/games/issues/DOM-1/post/approve", "POST", '{"publishAt":null}'],
	]);
});

test("reactions read as emoji with their counts", () => {
	assert.equal(reactionLabel("👍"), "👍");
	assert.equal(reactionLabel("custom:5368"), "custom emoji");
	assert.equal(reactionLabel("paid"), "stars");
	assert.equal(reactionTotal({"👍": 3, "🔥": 2}), 5);
	assert.equal(reactionTotal({}), 0);
});

test("a project has posts only with a Telegram channel of its own", () => {
	const setup = {channels: [{id: "a", projectId: "p1"}, {id: "b", projectId: null}, {id: "c", projectId: "p1"}]};
	assert.deepEqual(projectChannels(setup, "p1").map(channel => channel.id), ["a", "c"]);
	assert.deepEqual(projectChannels(setup, "p2"), []);
	assert.deepEqual(projectChannels(null, "p1"), []);
});

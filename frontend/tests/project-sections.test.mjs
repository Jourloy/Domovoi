import assert from "node:assert/strict";
import test from "node:test";
import {api} from "../lib/api.ts";
import {buildStageNames, isReady} from "../lib/builds.ts";
import {menuOrder, showProjectSections} from "../lib/routes.ts";

test("only an unfinished agent build hides project sections, regardless of the editable project state", () => {
	assert.equal(showProjectSections({state: "started", build: null}), true);
	for (const stage of Object.keys(buildStageNames)) {
		const build = {identifier: "GAME-1", stage};
		assert.equal(showProjectSections({state: "started", build}), stage === "done", stage);
	}
	assert.equal(showProjectSections({state: "completed", build: {stage: "demo"}}), false);
});

test("a finished project is marked only for its author, until they open it", () => {
	const project = awaitedBy => ({build: {identifier: "GAME-1", stage: "done", awaitedBy}});
	assert.equal(isReady(project("anna"), "anna"), true);
	assert.equal(isReady(project("anna"), "boris"), false);
	assert.equal(isReady(project(null), "anna"), false);
	assert.equal(isReady(project(undefined), "anna"), false);
	assert.equal(isReady({build: null}, "anna"), false);
});

test("pinned projects go first in the menu, and both parts stay in order by name", () => {
	const projects = ["Heather", "Arena", "Meadow", "Birch"].map(name => ({id: name, name}));
	const names = pinned => menuOrder(projects, pinned).map(project => project.name);
	assert.deepEqual(names([]), ["Arena", "Birch", "Heather", "Meadow"]);
	assert.deepEqual(names(["Meadow", "Heather", "archived"]), ["Heather", "Meadow", "Arena", "Birch"]);
});

test("project lists filter before the API limits or paginates the results", async t => {
	const calls = [];
	t.mock.method(globalThis, "fetch", async url => {
		const {pathname, searchParams} = new URL(url, "http://localhost");
		calls.push([pathname, Object.fromEntries(searchParams)]);
		return Response.json({videos: []});
	});
	await api.models("games", "forest");
	await api.references("games", "forest");
	await api.videos("games", "forest");
	await api.contacts("games", "forest", "Anna", 50);
	await api.conversations("games", {project: "forest", contact: "anna", offset: 50});
	const base = "/api/v1/workspaces/games";
	assert.deepEqual(calls, [
		[base + "/models", {project: "forest", reference: "false"}],
		[base + "/models", {project: "forest", reference: "true"}],
		[base + "/videos", {project: "forest"}],
		[base + "/contacts", {project: "forest", q: "Anna", offset: "50"}],
		[base + "/conversations", {project: "forest", contact: "anna", offset: "50"}],
	]);
});

test("a shared contact opens and leaves only the current project", async t => {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([url, init.method ?? "GET", init.body && JSON.parse(init.body).projectId]);
		return new Response(null, {status: 204});
	});
	await api.createContact("games", {name: "Anna", projectId: "forest"});
	await api.contact("games", "anna", "forest");
	await api.createConversation("games", {contactId: "anna", projectId: "forest", channel: "email", message: {body: "Hello"}});
	await api.unlinkContact("games", "forest", "anna");
	const base = "/api/v1/workspaces/games";
	assert.deepEqual(calls, [
		[base + "/contacts", "POST", "forest"],
		[base + "/contacts/anna?project=forest", "GET", undefined],
		[base + "/conversations", "POST", "forest"],
		[base + "/projects/forest/contacts/anna", "DELETE", undefined],
	]);
});

test("the project travels with the YouTube authorization and can be set for a connected channel", async t => {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([url, init.method ?? "GET", init.body && JSON.parse(init.body)]);
		return Response.json({});
	});
	await api.youtubeStart("games", "forest");
	await api.youtubeEdit("games", "en", "en", "forest");
	await api.youtubeEdit("games", "en", "English");
	await api.youtubeStart("games", null);
	await api.youtubeEdit("games", "en", "en", null);
	await api.youtubeSelection("games", "en", "forest");
	await api.saveYoutubeSelection("games", "en", {projectId: "forest", add: ["one"], remove: ["two"]});
	const base = "/api/v1/workspaces/games/channels";
	assert.deepEqual(calls, [
		[base + "/start?projectId=forest", "POST", undefined],
		[base + "/en", "PATCH", {language: "en", projectId: "forest"}],
		[base + "/en", "PATCH", {language: "English"}],
		[base + "/start", "POST", undefined],
		[base + "/en", "PATCH", {language: "en", projectId: null}],
		[base + "/en/uploads?projectId=forest", "GET", undefined],
		[base + "/en/uploads", "PATCH", {projectId: "forest", add: ["one"], remove: ["two"]}],
	]);
});

test("video and issue lists keep the whole archive and deduplicate overlapping pages", async t => {
	t.mock.method(globalThis, "fetch", async url => {
		const {pathname, searchParams} = new URL(url, "http://localhost");
		assert.equal(searchParams.get("project"), "forest");
		const offset = Number(searchParams.get("offset"));
		assert.ok(offset === 0 || offset === 500);
		const items = offset ? [{id: "499"}, {id: "500"}] : Array.from({length: 500}, (_, i) => ({id: String(i)}));
		return Response.json({[pathname.split("/").at(-1)]: items});
	});
	for (const result of [await api.videos("games", "forest"), await api.issues("games", {project: ["forest"]})]) {
		assert.equal(result.length, 501);
		assert.equal(result.at(-1).id, "500");
	}
});

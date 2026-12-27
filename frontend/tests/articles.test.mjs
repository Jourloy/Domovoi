import assert from "node:assert/strict";
import test from "node:test";
import {articleConversation, articleStartTab, articleSteps, articleWaitsFor, publicationState, readingMinutes, withCredits, withoutSources, withSources, wordCount} from "../lib/articles.ts";
import {articleQuality, articleRole, articleRoute} from "../lib/roles.ts";

const role = skill => ({id: skill, skill, name: skill, projectId: null, baseId: null, summary: "", craft: null, instructions: "", enabled: true, hands: [{agentId: "claude", model: ""}], autoAccept: null, files: []});
const article = {stage: "writing", reviewPlan: true, languages: ["ru"]};

test("an article shows only the stages somebody does", () => {
	assert.deepEqual(articleSteps(article, {checker: false, pictures: false}), {steps: ["idea", "research", "plan", "plan_review", "writing", "review", "localization", "publication"], current: 4});
	const bare = articleSteps({...article, stage: "published", reviewPlan: false, languages: []}, {checker: true, pictures: true});
	assert.deepEqual(bare, {steps: ["idea", "research", "plan", "writing", "check", "pictures", "review", "publication"], current: 8});
	assert.ok(articleSteps({...article, stage: "check"}, {checker: false, pictures: false}).steps.includes("check"), "the checker has left the team meanwhile");
});

test("who does a stage is decided the way the API does it", () => {
	const by = (team, stage) => articleRole(team.map(role), stage)?.skill;
	assert.equal(by(["lead", "writer", "researcher"], "research"), "researcher");
	assert.equal(by(["lead", "writer"], "research"), "lead");
	assert.equal(by(["lead", "writer"], "writing"), "writer");
	assert.equal(by(["lead"], "localization"), "lead");
	assert.equal(by(["lead"], "check"), undefined);
	const pictures = (team, ways) => articleRole(team.map(role), "pictures", ways)?.skill;
	assert.equal(pictures(["lead", "writer"], ["found"]), "writer");
	assert.equal(pictures(["lead", "artist"], ["found"]), "artist");
	assert.equal(pictures(["lead"], ["drawn"]), undefined);
	assert.equal(pictures(["artist"], []), undefined);
	assert.equal(articleRole([{...role("writer"), enabled: false}, role("lead")], "writing").skill, "lead");
});

test("the way of an article shows who is missing", () => {
	const keys = (skills, options) => articleRoute(skills.map(role), options).map(stop => (stop.who === "slot" ? `+${stop.key}` : stop.key));
	assert.deepEqual(keys(["lead"]), ["start", "research", "+researcher", "plan", "plan_review", "writing", "+checker", "pictures", "+artist", "review", "localization", "end"]);
	assert.ok(!keys(["lead", "artist"], {pictures: []}).includes("pictures"));
	assert.deepEqual(keys(["lead"], {pictures: ["drawn"]}).slice(-4), ["+artist", "review", "localization", "end"]);
	assert.deepEqual(keys(["lead", "writer", "researcher", "checker", "artist"], {reviewPlan: false, translated: false}), ["start", "research", "plan", "writing", "check", "pictures", "review", "end"]);
	const lacks = skills => articleQuality(skills.map(role)).lacks;
	assert.equal(lacks(["lead", "writer"]), "checker");
	assert.equal(lacks(["lead", "writer", "researcher", "checker"]), undefined);
});

test("an article waits for whom the API has named, and a question for the author", () => {
	const it = {stage: "review", assignee: {id: "me"}, creator: {id: "me"}, questionId: null};
	assert.equal(articleWaitsFor(it, "me"), true);
	assert.equal(articleWaitsFor(it, "you"), false);
	assert.equal(articleWaitsFor({...it, stage: "published"}, "me"), false);
	assert.equal(articleWaitsFor({...it, stage: "writing", assignee: {id: "agent"}, questionId: "q"}, "me"), true);
});

test("marks of facts become the numbers of their sources, but not in code", () => {
	const facts = [{number: 1, source: 1}, {number: 2, source: 1}, {number: 3, source: 2}];
	const sources = [{number: 1, url: "https://a.example/"}, {number: 2, url: null}];
	assert.equal(withSources("One[^1][^2]. Two[^3]. `[^1]`", facts, sources), "One [\\[1\\]](<https://a.example/>). Two \\[2\\]. `[^1]`");
	assert.equal(withSources("Gone[^9].", facts, sources), "Gone.");
	assert.equal(withoutSources("One[^1][^2]. `[^1]`"), "One. `[^1]`");
	const credit = {attachmentId: "a1", title: "Chair_1", author: "Ann", license: "CC BY 4.0", licenseUrl: "https://cc.example/by", url: "https://photos.example/1"};
	assert.equal(
		withCredits("One\n\n![x](attachment:a1)\n\nTwo", [credit]),
		"One\n\n![x](attachment:a1)\n\n*[Chair\\_1](<https://photos.example/1>) · Ann · [CC BY 4.0](<https://cc.example/by>)*\n\nTwo"
	);
});

test("words are counted the way the API counts them", () => {
	assert.equal(wordCount("## Two words[^1]\n\n![a blue chair](attachment:a)\n\n- https://a.example three"), 3);
	assert.equal(wordCount("办公椅子"), 2);
	assert.equal(readingMinutes("word ".repeat(1000)), 5);
});

test("what happens on the blog is told from the publication", () => {
	const it = {attempts: 0, retryAt: null, removing: false, versionId: null};
	assert.equal(publicationState(undefined, true), "waiting");
	assert.equal(publicationState(it, false), "none");
	assert.equal(publicationState({...it, attempts: 1, retryAt: "2026-01-01"}, true), "retrying");
	assert.equal(publicationState({...it, attempts: 1, versionId: "v"}, true), "failed");
	assert.equal(publicationState({...it, versionId: "v"}, true), "live");
	const page = {stage: "publication", versions: [{kind: "text", language: "en"}], publications: [it]};
	assert.equal(articleStartTab(page), "text");
	assert.equal(articleStartTab({...page, publications: [{...it, attempts: 1}]}), "publication");
});

test("the discussion shows people's words with what answers them", () => {
	const said = (id, kind, parentId = null) => ({id, parentId, author: {kind}});
	const list = [said("report", "app"), said("note", "person"), said("answer", "app", "note"), said("question", "app")];
	assert.deepEqual(articleConversation(list, "question").map(item => item.id), ["note", "answer", "question"]);
});

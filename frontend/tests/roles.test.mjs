import assert from "node:assert/strict";
import test from "node:test";
import {
	askOf, countsAssets, givable, issueQuality, issueRoute, judgedRole, modelQuality, modelRoute, modelsAcceptedBy, roleName, shortRoute, stageRole, teamOf,
	templates, wayOf, writerOf, writesUp,
} from "../lib/roles.ts";

const role = (id, skill, extra = {}) => ({
	id, skill, name: id, projectId: null, baseId: null, summary: "", craft: null, instructions: "", enabled: true, hands: [{agentId: "claude", model: ""}],
	autoAccept: null, files: [], createdAt: "2026-12-01T00:00:00Z", ...extra,
});
const lead = role("lead", "lead", {name: "Lead"});
const artist = role("artist", "artist", {hands: [{agentId: "codex", model: ""}, {agentId: "claude", model: ""}], instructions: "Warm."});
const checker = role("checker", "checker");
const modeller = role("modeller", "modeller", {hands: [{agentId: "codex", model: ""}]});
const step = (kind, who) => ({kind, who, agentId: "claude", statusId: kind, toId: "next", progressId: null, returnId: null});
const path = [step("groom", "lead"), step("work", "performer"), step("review", "checker")];
const kinds = stops => stops.map(stop => [stop.key, stop.who, stop.role?.id ?? null]);

test("a project has its own roles and versions next to those of the workspace", () => {
	const own = role("own", "writer", {projectId: "farm"});
	const version = role("version", "artist", {projectId: "farm", baseId: "artist", enabled: false});
	const second = role("second", "lead", {projectId: "farm"});
	const roles = [lead, artist, checker, own, version];
	assert.deepEqual(teamOf(roles, null).map(item => item.id), ["lead", "artist", "checker"]);
	assert.deepEqual(teamOf(roles, "farm").map(item => item.id), ["lead", "version", "checker", "own"]);
	assert.deepEqual(teamOf([...roles, second], "farm")[0].id, "second", "a project has one lead");
	assert.deepEqual(givable(teamOf(roles, "farm")).map(item => item.id), ["own"], "nobody gives work to the lead, the checker or a role that is off");
});

test("the project's own role goes before that of the workspace, as in the database", () => {
	const always = {rule: "always", threshold: null};
	const own = role("own", "modeller", {projectId: "farm", createdAt: "2026-12-02T00:00:00Z", autoAccept: always});
	const version = role("version", "modeller", {projectId: "farm", baseId: "modeller", createdAt: "2026-12-03T00:00:00Z"});
	assert.equal(modelsAcceptedBy(teamOf([lead, modeller, own], "farm")), "nobody");
	assert.equal(modelsAcceptedBy(teamOf([lead, modeller, own], null)), "you");
	assert.equal(stageRole(teamOf([lead, modeller, own, version], "farm"), "modeling").id, "own", "the older one of the project");
});

test("the way of an issue goes by the path and shows who is missing", () => {
	assert.deepEqual(kinds(issueRoute([lead], path, null)), [["start", "you", null], ["groom", "role", "lead"], ["give", "you", null], ["work", "agent", null], ["checker", "slot", null], ["end", "you", null]]);
	const full = issueRoute([lead, artist, checker], path, artist);
	assert.deepEqual(kinds(full), [["start", "you", null], ["groom", "role", "lead"], ["give", "you", null], ["work", "role", "artist"], ["review", "role", "checker"], ["end", "you", null]]);
	assert.deepEqual(full[3].faces, ["codex", "claude"]);
	assert.deepEqual(full[3].told.map(part => Boolean(part.own)), [false, false, true, false]);
	const reports = issueRoute([lead, checker], path, null)[4].about;
	const returns = issueRoute([lead, {...checker, autoAccept: {rule: "average", threshold: 8}}], path, null)[4].about;
	assert.match(reports, /only reports/);
	assert.match(returns, /goes back/, "the checker has a threshold");
});

test("an issue needs no title of its own only where the lead of the project will write it up", () => {
	const automation = {projects: ["farm"], path, agents: [{id: "claude", enabled: true}, {id: "codex", enabled: false}]};
	assert.equal(writerOf([lead], automation, "farm", "groom"), "claude");
	assert.equal(writerOf([lead], automation, "farm", "work"), null, "another status");
	assert.equal(writerOf([lead], automation, "shop", "groom"), null, "agents do not work in the project");
	assert.equal(writerOf([lead], automation, null, "groom"), null);
	assert.equal(writerOf([checker], automation, "farm", "groom"), null, "nobody leads");
	assert.equal(writerOf([{...lead, hands: [{agentId: "codex", model: ""}]}], automation, "farm", "groom"), null, "the agent is off");
	assert.equal(writerOf([lead], {...automation, path: path.slice(1)}, "farm", "groom"), null, "issues are not written up");
	assert.equal(writerOf([lead], null, "farm", "groom"), null);
});

test("whom a role may ask is the standard until the owner sets it, for a project's version too", () => {
	const standards = [{from: "modeller", to: "artist", mode: "free", max: 5}];
	const version = role("version", "artist", {projectId: "farm", baseId: "artist"});
	assert.deepEqual([askOf(modeller, version, standards).mode, askOf(modeller, version, standards).max], ["free", 5]);
	assert.equal(askOf(artist, modeller, standards).mode, "no");
	const set = {...modeller, asks: [{roleId: "artist", mode: "ask", max: 2}]};
	assert.equal(askOf(set, version, standards).mode, "ask", "a rule names the role of the workspace");
});

test("a team without a checker is told to add one", () => {
	assert.deepEqual([issueQuality([lead]).level, issueQuality([lead]).lacks], [2, "checker"]);
	assert.deepEqual([issueQuality([lead, artist, checker]).level, issueQuality([lead, artist, checker]).lacks], [3, undefined]);
});

test("only the lead is named in the reader's language until it is renamed", () => {
	assert.equal(roleName(lead), "Lead agent");
	assert.equal(roleName({...lead, name: "Boss"}), "Boss");
	assert.equal(roleName(artist), "artist");
	assert.deepEqual(templates.map(item => item.skill), ["artist", "modeller", "animator", "checker", "developer", "sound", "writer", "researcher", "sales", "custom"]);
});

test("a model goes from the lead to the artist and the modeler, and comes to a person in between", () => {
	const keys = (team, kind, performer) => modelRoute(team, kind, performer).map(stop => (stop.who === "slot" ? `+${stop.key}` : stop.key));
	const full = [lead, artist, modeller, checker];
	assert.deepEqual(keys(full, "model"), ["start", "brief", "draw", "look", "make", "check", "end"]);
	assert.deepEqual(keys([lead, modeller], "model"), ["start", "brief", "+artist", "make", "+checker", "end"], "without an artist it is built by the brief");
	assert.deepEqual(keys([lead], "model"), ["start", "brief", "+artist", "+modeller", "+checker", "end"]);
	const codex = {id: "codex", name: "Codex", kind: "app"};
	assert.deepEqual(modelRoute([lead], "model", codex).find(stop => stop.key === "make").faces, ["codex"], "a person has chosen who makes it");
	assert.deepEqual(keys(full, "set"), ["start", "brief", "draw", "look", "plan", "sheets", "make", "check", "end"]);
	assert.deepEqual(keys([lead, modeller, checker], "set"), ["start", "+artist", "plan", "make", "check", "end"]);
	assert.deepEqual(keys(full, "reference"), ["start", "brief", "draw", "look", "end"]);
	assert.deepEqual(keys(full, "animation"), ["start", "finding", "source", "draw", "look", "make", "end"]);
	const two = {...modeller, hands: [...modeller.hands, ...lead.hands]};
	assert.ok(keys([lead, artist, two], "model").includes("split"), "several modelers share the work");
});

test("whoever starts a model sees only what comes out of the agents and what is asked of a person", () => {
	const keys = (team, kind, performer) => shortRoute(modelRoute(team, kind, performer)).map(stop => stop.key);
	const full = [lead, artist, modeller, checker];
	const sure = {...modeller, autoAccept: {rule: "always", threshold: null}};
	assert.deepEqual(keys(full, "model"), ["draw", "look", "make", "end"]);
	assert.deepEqual(keys(full, "set"), ["draw", "look", "make", "end"]);
	assert.deepEqual(keys([lead, artist, sure], "set"), ["draw", "look", "make"], "nobody is asked about the assets");
	assert.deepEqual(keys([lead, modeller], "model"), ["make", "end"]);
	assert.deepEqual(keys(full, "reference"), ["draw", "look"]);
	assert.deepEqual(keys(full, "animation"), ["finding", "source", "draw", "look", "make", "end"]);
	assert.match(modelQuality([lead, artist, sure], "set").about, /saved right away/);
	assert.match(modelQuality([lead, artist, sure], "set", {id: "codex"}).about, /before you/, "a person accepts the work of a chosen agent");
});

test("the lead does not write a task up for itself", () => {
	assert.equal(writesUp([lead, modeller], "model"), true);
	assert.equal(writesUp([lead, role("own", "modeller")], "model"), false);
	assert.equal(writesUp([lead], "set"), false, "the lead plans a set without an artist itself");
	assert.equal(writesUp([lead], "model", {id: "claude"}), false);
	assert.equal(writesUp([artist, modeller], "model"), false);
});

test("work passes without a person only where the role says so", () => {
	const sure = {...artist, autoAccept: {rule: "always", threshold: null}};
	const scored = {...modeller, autoAccept: {rule: "average", threshold: 9}};
	const keys = team => modelRoute(team, "model").map(stop => stop.key);
	assert.deepEqual(keys([lead, sure, scored, checker]), ["start", "brief", "draw", "make", "check"]);
	assert.ok(keys([lead, sure, scored]).includes("end"), "without a checker there are no scores to accept by");
	const review = {stage: "model_review", performer: null, isSet: false, isReference: false, assetCount: null};
	assert.equal(judgedRole([scored], review).id, "modeller");
	assert.equal(judgedRole([scored], {...review, performer: {id: "codex"}}), undefined);
	assert.equal(judgedRole([sure], {...review, stage: "references_review", isSet: true}), undefined, "a person says how many assets there are");
	assert.equal(modelsAcceptedBy([lead]), "you", "an agent is chosen for each model");
	assert.equal(modelsAcceptedBy([modeller, checker]), "you");
	assert.equal(modelsAcceptedBy([scored, checker]), "checker");
	assert.equal(modelsAcceptedBy([scored]), "you", "nobody gives scores");
	assert.equal(modelsAcceptedBy([{...modeller, autoAccept: {rule: "always", threshold: null}}]), "nobody");
	assert.equal(countsAssets([artist], "set"), false);
	assert.equal(countsAssets([sure], "set"), true);
	assert.equal(countsAssets([], "model"), false);
});

test("a team that lacks somebody says what will be worse for it", () => {
	const quality = (team, kind) => {
		const {level, lacks} = modelQuality(team, kind);
		return [level, lacks];
	};
	assert.deepEqual(quality([lead], "model"), [1, "modeller"]);
	assert.deepEqual(quality([lead, modeller], "model"), [1, "artist"]);
	assert.deepEqual(quality([lead, artist, modeller], "set"), [2, "checker"]);
	assert.deepEqual(quality([lead, artist, modeller, checker], "model"), [3, undefined]);
	assert.deepEqual(quality([lead, artist, modeller], "animation"), [2, "animator"]);
	assert.deepEqual(quality([lead], "reference"), [1, "artist"]);
});

test("the way of a model shows what has been done and whom the team has for the rest", () => {
	const model = {stage: "modeling", versions: [{stage: "brief"}], performer: null};
	assert.deepEqual(wayOf([lead, artist, modeller], model), {briefed: true, drawn: false, checked: false}, "an artist who came later draws nothing");
	assert.deepEqual(wayOf([lead, artist, modeller, checker], {...model, stage: "idea", versions: []}), {briefed: true, drawn: true, checked: true});
	assert.equal(stageRole([lead, modeller], "animating").id, "modeller");
	assert.equal(stageRole([modeller], "finding").id, "modeller");
	assert.equal(stageRole([modeller], "brief"), undefined);
});

import assert from "node:assert/strict";
import test from "node:test";
import {givable, issueQuality, issueRoute, namesAgents, pathByTeam, roleName, takersOf, teamOf, templates} from "../lib/roles.ts";
import {sameInput, workStatusOf} from "../lib/automation.ts";

const role = (id, skill, extra = {}) => ({
	id, skill, name: id, projectId: null, baseId: null, summary: "", craft: null, instructions: "", enabled: true, hands: [{agentId: "claude", model: ""}], ...extra,
});
const lead = role("lead", "lead", {name: "Lead"});
const artist = role("artist", "artist", {hands: [{agentId: "codex", model: ""}, {agentId: "claude", model: ""}], instructions: "Warm."});
const checker = role("checker", "checker");
const step = (kind, who, extra) => ({kind, who, agentId: "claude", statusId: kind, toId: "next", returnId: null, memberIds: [], ...extra});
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
	assert.equal(takersOf(teamOf(roles, null), {role: {id: "artist"}}).id, "artist");
	assert.equal(takersOf(teamOf(roles, "farm"), {role: {id: "artist"}}).id, "lead");
});

test("the way of an issue goes by the path and shows who is missing", () => {
	const name = id => id.toUpperCase();
	assert.deepEqual(kinds(issueRoute([lead], path, null, name)), [["start", "you", null], ["groom", "role", "lead"], ["work", "role", "lead"], ["checker", "slot", null], ["end", "you", null]]);
	const full = issueRoute([lead, artist, checker], path, artist, name);
	assert.deepEqual(kinds(full), [["start", "you", null], ["groom", "role", "lead"], ["work", "role", "artist"], ["review", "role", "checker"], ["end", "you", null]]);
	assert.deepEqual(full[2].faces, ["codex", "claude"]);
	assert.deepEqual(full[2].told.map(part => Boolean(part.own)), [false, false, true, false]);
	const named = issueRoute([lead, artist], [step("work", null, {agentId: "codex"})], artist, name);
	assert.deepEqual([named[1].who, named[1].name, named[1].role], ["agent", "CODEX", undefined], "a named agent does it whatever the role");
});

test("a team without a checker is told to add one", () => {
	assert.deepEqual([issueQuality([lead]).level, issueQuality([lead]).lacks], [2, "checker"]);
	assert.deepEqual([issueQuality([lead, artist, checker]).level, issueQuality([lead, artist, checker]).lacks], [3, undefined]);
});

test("a path with named agents can go by the team", () => {
	const old = path.map(item => ({...item, who: null}));
	assert.equal(namesAgents(path, [lead]), false);
	assert.equal(namesAgents(old, [lead]), true);
	assert.deepEqual(pathByTeam(old, [lead]).map(item => item.who), ["lead", "performer", null], "the evaluator stays while there is no checker");
	assert.deepEqual(pathByTeam(old, [lead, checker]).map(item => item.who), ["lead", "performer", "checker"]);
	const automation = {path, projectPaths: {farm: [step("work", null, {agentId: "codex", statusId: "codex"}), ...path]}};
	assert.equal(workStatusOf(automation, null, "codex"), "work", "whoever an issue is for takes it there");
	assert.equal(workStatusOf(automation, "farm", "codex"), "codex");
	const input = {projects: [], pushMain: [], projectComputers: {}, projectHelpers: {}, projectPaths: {}, path};
	assert.equal(sameInput(input, {...input, path: path.map(item => ({...item, agentId: null}))}), true, "whom a step falls to is not a setting");
});

test("only the lead is named in the reader's language until it is renamed", () => {
	assert.equal(roleName(lead), "Lead agent");
	assert.equal(roleName({...lead, name: "Boss"}), "Boss");
	assert.equal(roleName(artist), "artist");
	assert.deepEqual(templates.map(item => item.skill), ["artist", "modeller", "animator", "checker", "developer", "sound", "writer", "custom"]);
});

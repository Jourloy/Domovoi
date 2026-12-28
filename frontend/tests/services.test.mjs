import assert from "node:assert/strict";
import test from "node:test";
import {api} from "../lib/api.ts";
import {available, modelShortfall, setupStep} from "../lib/service-setup.ts";

test("an invitation to Tripo and the recipient's proof travel only in POST bodies", async t => {
	for (const service of ["tripo"]) {
		const calls = [];
		t.mock.method(globalThis, "fetch", async (url, init) => {
			calls.push([url, init.method, init.body && JSON.parse(init.body)]);
			return new Response(null, {status: 204});
		});
		await api.loginInvite("games", service);
		await api.loginPreview(service, "link");
		await api.loginGuestStart(service, "link");
		await api.loginGuestConnect(service, "proof", "state", "code");
		const guest = "/api/v1/connections/" + service;
		assert.deepEqual(calls, [
			[`/api/v1/workspaces/games/services/${service}/invite`, "POST", undefined],
			[guest + "/preview", "POST", {token: "link"}],
			[guest + "/start", "POST", {token: "link"}],
			[guest + "/connect", "POST", {proof: "proof", state: "state", code: "code"}],
		]);
		t.mock.restoreAll();
	}
});

test("service settings keep credentials out of URLs and omit the key on limit changes", async t => {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([url, init.method, init.body && JSON.parse(init.body)]);
		return new Response(null, {status: 204});
	});
	const base = "/api/v1/workspaces/games/services";
	const settings = {
		limit: 1,
		agentIds: ["a"],
		budget: 500,
		perProject: 250,
		perIssue: 100,
		perCall: 50,
	};
	await api.saveService("games", "gemini", {...settings, key: "test-key"});
	await api.saveService("games", "gemini", {...settings, limit: 0, key: undefined});
	await api.saveService("games", "scenario", {...settings, key: "public:private"});
	await api.loginStart("games", "meshy");
	await api.loginConnect("games", "meshy", "state", "code");
	await api.removeService("games", "meshy");
	assert.deepEqual(calls, [
		[base + "/gemini", "PUT", {...settings, key: "test-key"}],
		[base + "/gemini", "PUT", {...settings, limit: 0}],
		[base + "/scenario", "PUT", {...settings, key: "public:private"}],
		[base + "/meshy/start", "POST", undefined],
		[base + "/meshy/connect", "POST", {state: "state", code: "code"}],
		[base + "/meshy", "DELETE", undefined],
	]);
});

test("readiness only calls the owner's check, with no tool, prompt or credentials", async t => {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		calls.push([url, init.method, init.body]);
		return new Response(null, {status: 204});
	});
	for (const service of ["elevenlabs", "gemini", "tripo", "meshy", "scenario"]) {
		await api.checkService("games", service);
		assert.deepEqual(calls.pop(), [`/api/v1/workspaces/games/services/${service}/check`, "POST", undefined]);
	}
	assert.equal(calls.length, 0);
});

const connected = {
	service: "tripo", used: 0, reserved: 0, limit: 1, budget: 250,
	perProject: 200, perIssue: 200, perCall: 200, agentIds: ["a"],
};

test("Tripo and Meshy continue after OAuth and only active agents count towards readiness", () => {
	assert.equal(setupStep(undefined, []).step, 1);
	assert.equal(setupStep({...connected, limit: 0, budget: 0, agentIds: []}, ["a"]).step, 2);
	assert.equal(setupStep({...connected, agentIds: []}, ["a"]).step, 3);
	assert.equal(setupStep(connected, ["removed"]).step, 3);
	assert.equal(setupStep(connected, ["a"]).step, 4);
});

test("every limit has to be set, and the reserve leaves a fifth of the budget", () => {
	for (const field of ["limit", "budget", "perProject", "perIssue", "perCall"]) {
		assert.equal(setupStep({...connected, [field]: 0}, ["a"]).step, 2, field);
	}
	assert.equal(setupStep({...connected, used: 1}, ["a"]).step, 2);
	assert.equal(setupStep({...connected, budget: 249, reserved: 199}, ["a"]).step, 2);
	assert.equal(setupStep({...connected, budget: 250, reserved: 199}, ["a"]).step, 4);
	assert.equal(available(249, 10), 189);
	assert.equal(available(10, 100), 0);
});

test("without limits only the connection and the agents are left to set", () => {
	const free = {...connected, unlimited: true, limit: 0, budget: 0, perProject: 0, perIssue: 0, perCall: 0};
	assert.equal(setupStep(free, ["a"]).step, 4);
	assert.equal(setupStep({...free, agentIds: []}, ["a"]).step, 3);
	assert.equal(modelShortfall(free), "");
});

test("model checks account for every cap and distinguish smaller operations", () => {
	for (const [service, cost] of [["tripo", 200], ["meshy", 50]]) {
		const saved = {...connected, service};
		assert.equal(modelShortfall(saved), "");
		for (const field of ["perProject", "perIssue", "perCall"]) {
			assert.match(modelShortfall({...saved, [field]: cost - 1}), new RegExp(String(cost)));
		}
		assert.ok(modelShortfall({...saved, reserved: 201 - cost}));
	}
	assert.equal(modelShortfall({...connected, service: "scenario", perCall: 1}), "");
});

import assert from "node:assert/strict";
import test, {mock} from "node:test";
import {issueQuery} from "../lib/api.ts";
import {buildActivity, buildAgents, buildDefaults, buildRoles, buildScopes, buildSteps, plannedStages, scopeText} from "../lib/builds.ts";
import {ableComputers, agentTrouble, backText, commonReport, computerOf, inputOf, limitOf, requirementsOf, specsText} from "../lib/automation.ts";
import {assistantPrompt} from "../lib/assistant.ts";
import {readyAgents} from "../lib/analyses.ts";
import {billingPeriods, largerPlans, planPrice} from "../lib/billing.ts";
import {channelGrids, channelHref, channelNames, channelText, linkChannels} from "../lib/channels.ts";
import {preview, resultOf, stateNames} from "../lib/conversations.ts";
import {fileMarkdown, insertBlocks, namesFile, withIds, withoutFile} from "../lib/files.ts";
import {ISSUE_KEY_PATTERN, SLUG_PATTERN, count, fileSize, formatDay, issueKeyFrom, listOrder, mergeStatuses, slugify, startedStep, startsBlock, statusesFor} from "../lib/format.ts";
import {labelGrids, labelIcons} from "../lib/labels.ts";
import {mentionAt, remarkMentions} from "../lib/mentions.ts";
import {clothes, doubled, face, hairstyles, headOf, lookOf, shoulders, skins} from "../lib/portraits.ts";
import {allowedTarget, connectorTarget, hasSafeOrigin, isIntake, isEventStream, safeRefreshCookie} from "../lib/proxy-policy.ts";
import {releaseFrom, releaseUrl} from "../lib/releases.ts";
import {connectRequest, homePath, inviteOf, safeNext} from "../lib/routes.ts";
import {collects, everyDay, formatValue, platformMetrics, shiftDay, summary} from "../lib/stats.ts";
import {
	calendarDates,
	dayOf,
	enabledStages,
	isLate,
	isOut,
	monthDays,
	moveToDay,
	nextStage,
	remarkTimecodes,
	readyVersion,
	releaseAt,
	routeSteps,
	scheduledOnYoutube,
	timecode,
	toLocalInput,
	waitsFor,
} from "../lib/videos.ts";
import {assetList, canDraw, modelConversation, modelList, modelPicture, modelReviewVersion, modelStartTab, modelSteps, modelUndo, modelWaitsFor, versionContents} from "../lib/models.ts";

/** Whom the team of a project has for its models. */
const DRAWN = {drawn: true};
const FULL = {drawn: true, checked: true};

test("the addresses of the connector are open and nothing next to them is", () => {
	assert.equal(connectorTarget("/mcp", "POST"), true);
	assert.equal(connectorTarget("/oauth/token", "POST"), true);
	assert.equal(connectorTarget("/oauth/token", "GET"), false);
	assert.equal(connectorTarget("/oauth/authorize", "POST"), false);
	assert.equal(connectorTarget("/.well-known/oauth-protected-resource/mcp", "GET"), true);
	assert.equal(connectorTarget("/.well-known/openid-configuration", "GET"), false);
	assert.equal(connectorTarget("/oauth/../api/v1/admin", "POST"), false);
	assert.equal(connectorTarget("constructor", "GET"), false);
});

test("the proxy passes the session routes of Auth and the Domovoi API only", () => {
	assert.equal(allowedTarget(["auth", "oauth", "exchange"], "POST"), "auth");
	assert.equal(allowedTarget(["auth", "refresh"], "POST"), "auth");
	assert.equal(allowedTarget(["auth", "refresh"], "GET"), null);
	assert.equal(allowedTarget(["auth", "projects", "domovoi", "methods"], "GET"), "auth");
	assert.equal(allowedTarget(["auth", "login"], "POST"), null);
	assert.equal(allowedTarget(["auth", "admin", "projects"], "GET"), null);
	assert.equal(allowedTarget(["workspaces", "acme", "issues"], "GET"), "backend");
	assert.equal(allowedTarget(["orders"], "POST"), "backend");
	assert.equal(allowedTarget(["orders"], "GET"), null);
	assert.equal(allowedTarget(["orders", "claim"], "POST"), null);
	assert.equal(allowedTarget(["admin", "people"], "GET"), "backend");
	assert.equal(allowedTarget(["mcp"], "POST"), "backend");
	assert.equal(allowedTarget(["connections", "exchange"], "POST"), "backend");
	assert.equal(allowedTarget(["internal", "tokens", "inspect"], "POST"), null);
	assert.equal(allowedTarget(["workspaces", "..", "x"], "GET"), null);
	assert.equal(allowedTarget(["telemetry"], "POST"), "backend");
	assert.equal(allowedTarget(["telemetry"], "GET"), null);
});

test("a server of one's own signs people in by itself", () => {
	for (const route of ["login", "register", "refresh", "logout"]) {
		assert.equal(allowedTarget(["auth", route], "POST", true), "auth");
		assert.equal(allowedTarget(["auth", route], "GET", true), null);
	}
	assert.equal(allowedTarget(["auth", "oauth", "exchange"], "POST", true), null);
	assert.equal(allowedTarget(["auth", "projects", "domovoi", "methods"], "GET", true), null);
	assert.equal(allowedTarget(["telemetry"], "POST", true), null);
	assert.equal(allowedTarget(["admin", "telemetry"], "PUT", true), "backend");
	assert.equal(inviteOf("/invite/ab_C-1"), "ab_C-1");
	for (const next of [null, "/w/acme", "/invite/", "/invite/a/b", "https://evil.example/invite/a"]) assert.equal(inviteOf(next), null);
});

test("bugs come to a project's link from any origin, and nothing else does", () => {
	assert.equal(allowedTarget(["intake", "token"], "POST"), "backend");
	assert.equal(allowedTarget(["intake", "token"], "GET"), null);
	assert.equal(allowedTarget(["intake"], "POST"), null);
	assert.equal(allowedTarget(["intake", "token", "x"], "POST"), null);
	assert.ok(isIntake(["intake", "token"], "POST"));
	assert.equal(allowedTarget(["requests", "token"], "POST"), "backend");
	assert.equal(allowedTarget(["requests", "token"], "GET"), null);
	assert.ok(isIntake(["requests", "token"], "POST"));
	assert.ok(!isIntake(["workspaces", "acme", "issues"], "POST"));
});

test("the billing period selects the full price and the renewal interval", () => {
	const studio = {price: 100, sixMonthPrice: 500, yearPrice: 1000};
	assert.deepEqual(
		Object.values(billingPeriods).map(period => [period.label, planPrice(studio[period.price]), period.days]),
		[["1 month", "$100", 30], ["6 months", "$500", 180], ["1 year", "$1,000", 365]]
	);
});

test("only a plan larger than the person's can be bought", () => {
	assert.equal(planPrice(20), "$20");
	assert.equal(planPrice(100), "$100");
	assert.equal(planPrice(2000, "RUB"), "2,000\u00a0₽");
	const plans = ["free", "pro", "studio"].map(id => ({id}));
	assert.deepEqual(largerPlans({plans, plan: "pro"}).map(({id}) => id), ["studio"]);
	assert.deepEqual(largerPlans({plans, plan: "studio"}), []);
});

test("only the workspace's stream of changes is passed on without a time limit", () => {
	assert.ok(isEventStream(["workspaces", "acme", "events"], "GET"));
	assert.ok(!isEventStream(["workspaces", "acme", "events"], "POST"));
	assert.ok(!isEventStream(["workspaces", "acme", "issues"], "GET"));
	assert.ok(!isEventStream(["workspaces", "acme", "issues", "events"], "GET"));
});

test("writes need this site's Origin, or a bearer token from a client without one", () => {
	const base = {appOrigin: "https://domovoi.example", authorization: null};
	assert.ok(hasSafeOrigin({...base, method: "GET", target: "backend", origin: null}));
	assert.ok(hasSafeOrigin({...base, method: "POST", target: "auth", origin: "https://domovoi.example"}));
	assert.ok(!hasSafeOrigin({...base, method: "POST", target: "auth", origin: "https://evil.example"}));
	assert.ok(!hasSafeOrigin({...base, method: "POST", target: "auth", origin: null}));
	assert.ok(!hasSafeOrigin({...base, method: "POST", target: "backend", origin: null}));
	assert.ok(hasSafeOrigin({...base, method: "POST", target: "backend", origin: null, authorization: "Bearer dmv_x"}));
	assert.ok(!hasSafeOrigin({...base, method: "POST", target: "auth", origin: null, authorization: "Bearer dmv_x"}));
});

test("only the refresh cookie comes back, scoped to the auth path", () => {
	assert.equal(safeRefreshCookie("session=1; Path=/", true), null);
	assert.equal(
		safeRefreshCookie("auth_refresh=abc; Path=/; Domain=.jourloy.com; Max-Age=60; SameSite=None", true),
		"auth_refresh=abc; Path=/api/v1/auth; HttpOnly; SameSite=Lax; Secure; Max-Age=60"
	);
});

test("addresses and issue keys are suggested from names", () => {
	assert.equal(slugify("Студия Север"), "studiya-sever");
	assert.equal(slugify("  Acme, Inc.  "), "acme-inc");
	assert.ok(SLUG_PATTERN.test(slugify("Студия Север")));
	assert.equal(issueKeyFrom("Разработка"), "RAZ");
	assert.equal(issueKeyFrom("Я"), "YA");
	assert.equal(issueKeyFrom("42"), "TASK");
	assert.ok(ISSUE_KEY_PATTERN.test(issueKeyFrom("Design")));
	assert.ok(!ISSUE_KEY_PATTERN.test("1AB"));
});

test("counts agree with the number", () => {
	assert.equal(count(1, ["issue", "issues"]), "1\u00a0issue");
	assert.equal(count(3, ["issue", "issues"]), "3\u00a0issues");
	assert.equal(count(1234, ["issue", "issues"]), "1,234\u00a0issues");
});

test("sizes of files are short", () => {
	assert.equal(fileSize(2), "1\u00a0KB");
	assert.equal(fileSize(512_400), "512\u00a0KB");
	assert.equal(fileSize(3_440_000), "3.4\u00a0MB");
});

test("issue filters repeat a parameter for each value", () => {
	assert.equal(issueQuery({project: ["site"], assignee: ["me", "none"], q: ""}), "?project=site&assignee=me&assignee=none");
	assert.equal(issueQuery({}), "");
});

test("sign-in returns only to pages of this site", () => {
	assert.equal(safeNext("/w/acme"), "/w/acme");
	assert.equal(safeNext("//evil.example"), null);
	assert.equal(safeNext("https://evil.example"), null);
	const fresh = {user: {id: "1", name: "", kind: "human"}, workspaces: []};
	assert.equal(homePath(fresh, "/w/acme"), "/onboarding");
	assert.equal(homePath(fresh, "/invite/abc"), "/invite/abc");
	assert.equal(homePath(fresh, "/connect?port=5000"), "/connect?port=5000");
	assert.equal(homePath(fresh, "/oauth/authorize?client_id=x"), "/oauth/authorize?client_id=x");
	const member = {user: {id: "1", name: "Anna", kind: "human"}, workspaces: [{id: "w", slug: "acme", name: "Acme", role: "member"}]};
	assert.equal(homePath(member, null), "/w/acme");
	assert.equal(homePath(member, "/w/acme/my"), "/w/acme/my");
});

test("the tray app gets its code back on the loopback address only", () => {
	const ask = "port=51234&state=s&challenge=c&agent=Claude&agent=Codex";
	const request = connectRequest(new URLSearchParams(ask));
	assert.deepEqual(request.agents, ["Claude", "Codex"]);
	assert.equal(request.callback({code: "a b"}), "http://127.0.0.1:51234/callback?code=a+b&state=s");
	for (const port of ["", "80", "70000", "1e3.5", "5000@evil.example"]) {
		assert.equal(connectRequest(new URLSearchParams(ask.replace("51234", port))), null);
	}
	assert.equal(connectRequest(new URLSearchParams("port=51234&state=s&challenge=c")), null);
});

test("downloads come from the update manifests, and only when every platform has the same version", () => {
	const manifest = (version, ...files) =>
		`version: ${version}\nfiles:\n${files.map(file => `  - url: ${file}\n    sha512: abc==\n    size: 120348040\n`).join("")}path: ${files[0]}\n`;
	const manifests = {
		"latest.yml": manifest("0.3.0", "Domovoi-0.3.0-win-x64.exe"),
		"latest-mac.yml": manifest(
			"0.3.0",
			"Domovoi-0.3.0-mac-x64.zip",
			"Domovoi-0.3.0-mac-arm64.zip",
			"Domovoi-0.3.0-mac-x64.dmg",
			"Domovoi-0.3.0-mac-arm64.dmg",
		),
		"latest-linux.yml": manifest("0.3.0", "Domovoi-0.3.0-linux-x86_64.AppImage"),
	};
	const release = releaseFrom(manifests);
	assert.equal(release.version, "0.3.0");
	assert.deepEqual(
		release.downloads.map(download => download.href.slice(releaseUrl(undefined).length + 1)),
		[
			"Domovoi-0.3.0-win-x64.exe",
			"Domovoi-0.3.0-mac-arm64.dmg",
			"Domovoi-0.3.0-mac-x64.dmg",
			"Domovoi-0.3.0-linux-x86_64.AppImage",
		],
	);
	assert.equal(release.downloads[0].size, 120348040);
	assert.equal(releaseFrom({...manifests, "latest-linux.yml": manifest("0.2.4", "Domovoi-0.2.4-linux-x86_64.AppImage")}), null);
	assert.equal(releaseFrom({}), null);
	// The app for AI assistants comes with the release, but earlier ones do not have it.
	assert.equal(release.assistant, undefined);
	assert.equal(releaseFrom({...manifests, "assistant.json": '{"version":"0.2.4","files":{}}'}).assistant, undefined);
	assert.equal(releaseFrom({...manifests, "assistant.json": '{"version":"0.3.0","files":{}}'}).assistant, `${releaseUrl(undefined)}/assistant.sh`);
	// A server of one's own takes the files from the release of its version.
	assert.equal(
		releaseFrom(manifests, releaseUrl("0.3.0")).downloads[0].href,
		"https://github.com/Jourloy/Domovoi/releases/download/v0.3.0/Domovoi-0.3.0-win-x64.exe",
	);
});

test("the prompt for an assistant names this server and asks for an invite only without one", () => {
	const place = {script: "https://example.com/assistant.sh", site: "https://domovoi.example"};
	const asks = assistantPrompt(place);
	assert.match(asks, /curl -fsSL https:\/\/example\.com\/assistant\.sh \| sh -s -- --site https:\/\/domovoi\.example\n/);
	assert.match(asks, /Ask me for an invite/);
	const has = assistantPrompt({...place, invite: "ABCD-EFGH-JKLM"});
	assert.match(has, /connect ABCD-EFGH-JKLM\n/);
	assert.doesNotMatch(has, /Ask me for an invite/);
});

test("agents are suggested for the @ being typed", () => {
	assert.deepEqual(mentionAt("ask @co", 7), {start: 4, query: "co"});
	assert.deepEqual(mentionAt("@Claude on", 10), {start: 0, query: "Claude on"});
	assert.deepEqual(mentionAt("@", 1), {start: 0, query: ""});
	assert.equal(mentionAt("me@co", 5), null);
	assert.equal(mentionAt("@codex\nlook", 11), null);
	assert.equal(mentionAt("look @codex", 4), null);
});

test("only the agents the API found are highlighted, and not in code", () => {
	const marked = (names, ...children) => {
		const tree = {type: "root", children};
		remarkMentions(names)()?.(tree);
		return tree.children.filter(node => node.type === "mention").map(node => node.children[0].value);
	};
	const text = value => ({type: "text", value});
	assert.deepEqual(marked(["Codex"], text("@codex, not @claude or @codex-cli")), ["@codex"]);
	assert.deepEqual(marked(["Claude", "Claude Mac"], text("@Claude Mac and @claude")), ["@Claude Mac", "@claude"]);
	assert.deepEqual(marked(["C++ (бот)"], text("(@c++ (бот))")), ["@c++ (бот)"]);
	assert.deepEqual(marked([], text("@codex @")), []);
	assert.deepEqual(marked(["Codex"], {type: "inlineCode", value: "@codex"}), []);
});

test("a video waits for whoever makes its next step", () => {
	const video = {stage: "review", posts: [], assignee: {id: "anya"}, creator: {id: "anya"}, questionId: null};
	assert.ok(waitsFor(video, "anya"));
	assert.ok(!waitsFor(video, "boris"));
	assert.ok(waitsFor({...video, assignee: null}, "boris"));
	assert.ok(!waitsFor({...video, stage: "idea", assignee: null}, "boris"));
	assert.ok(!waitsFor({...video, stage: "production", assignee: {id: "claude"}}, "anya"));
	assert.ok(waitsFor({...video, stage: "production", assignee: {id: "claude"}, questionId: "q"}, "anya"));
	assert.ok(!waitsFor({...video, stage: "published"}, "anya"));
});

test("only agents with an image tool draw references", () => {
	for (const name of ["Codex", "antigravity", "Codex on a laptop"]) assert.ok(canDraw({kind: "app", name}), name);
	assert.ok(!canDraw({kind: "app", name: "Claude"}));
	assert.ok(!canDraw({kind: "human", name: "Codex"}));
});

test("the model opens the work to review, even after going back with later versions still attached", () => {
	const model = {parts: [{}], versions: [{stage: "modeling"}, {stage: "references"}]};
	assert.equal(modelStartTab({...model, stage: "idea"}), "description");
	assert.equal(modelStartTab({...model, stage: "references_review"}), "references");
	assert.equal(modelStartTab({...model, stage: "parts"}), "parts");
	assert.equal(modelStartTab({...model, stage: "model_review"}), "modeling");
	assert.equal(modelStartTab({...model, stage: "modeling", versions: [{stage: "references"}]}), "references");
	assert.equal(modelStartTab({...model, stage: "references", versions: []}), "description");
});

test("animation reviews open the latest work for the current decision, including after undo", () => {
	const versions = [
		{stage: "animating", id: "clip"}, {stage: "motion_references", id: "poses"},
		{stage: "finding", id: "shot"}, {stage: "finding", id: "other"},
	];
	const model = {parts: [], versions};
	for (const [stage, index] of [["source_review", 2], ["motion_review", 1], ["animation_review", 0]]) {
		assert.equal(modelReviewVersion({...model, stage}), versions[index]);
		assert.equal(modelStartTab({...model, stage}), versions[index].stage);
	}
	assert.equal(modelReviewVersion({...model, stage: "animating"}), undefined);
	assert.equal(modelStartTab({...model, stage: "finding", versions: []}), "description");
	assert.equal(modelStartTab({...model, stage: "motion_references", versions: versions.slice(2)}), "finding");
	assert.equal(modelStartTab({...model, stage: "animating", versions: versions.slice(1)}), "motion_references");
	assert.equal(modelStartTab({...model, stage: "saved"}), "animating");
	assert.equal(modelUndo("motion_references", "source_review").button, "Undo model choice");
	assert.equal(modelUndo("motion_references", "motion_review").button, "Undo requested changes");
	assert.equal(modelUndo("animating", "motion_review").button, "Undo reference acceptance");
	assert.equal(modelUndo("animating", "animation_review").button, "Undo requested changes");
});

test("the animation route skips model construction and review by agents", () => {
	const route = ["idea", "finding", "source_review", "motion_references", "motion_review", "animating", "animation_review", "saving_animation"];
	for (const [current, stage] of [...route, "saved"].entries()) {
		assert.deepEqual(modelSteps(stage, FULL, {isAnimation: true}), {steps: route, current});
	}
	assert.deepEqual(modelSteps("idea", DRAWN).steps, ["idea", "references", "references_review", "modeling", "model_review", "saving"]);
});

test("a model gallery follows the version, not the order of the issue's uploads", () => {
	const picture = {id: "a", fileName: "front.png", contentType: "image/png", url: "/front", downloadUrl: "/a"};
	const movie = {...picture, id: "b", contentType: "video/mp4", url: "/turn"};
	const source = {...picture, id: "c", contentType: "application/octet-stream", url: null};
	const body = [
		"![Turn](attachment:b)", "[](attachment:a)", "![Again](attachment:a)", "[Model](attachment:c)",
		"Details in the [file](attachment:c).", "![No access](attachment:d)",
	].join("\n");
	const {media, files, text} = versionContents(body, [
		picture, movie, source, {...picture, id: "other"}, {...picture, id: "d", downloadUrl: null},
	]);
	assert.deepEqual(media, [
		{id: "b", url: "/turn", caption: "Turn", video: true},
		{id: "a", url: "/front", caption: "front.png", video: false},
	]);
	assert.deepEqual(files, [source]);
	assert.equal(text, "Details in the [file](attachment:c).\n![No access](attachment:d)");
	assert.equal(versionContents(body, []).text, body);
});

test("model discussion keeps questions and conversations with people together with their replies", () => {
	const human = {kind: "human"};
	const agent = {kind: "app"};
	const comments = [
		{id: "log", author: agent}, {id: "log-reply", author: agent, parentId: "log"},
		{id: "thread", author: agent}, {id: "reply", author: human, parentId: "thread"},
		{id: "follow", author: agent, parentId: "thread"}, {id: "person", author: human},
		{id: "context", author: agent}, {id: "question", author: agent, parentId: "context"},
	];
	assert.deepEqual(modelConversation(comments, "question"), comments.slice(2));
	assert.deepEqual(modelConversation(comments, null), comments.slice(2, 6));
	const report = {id: "score", author: agent, evaluation: true};
	assert.deepEqual(modelConversation([...comments, report], null), [...comments.slice(2, 6), report]);
	// Why an agent has sent back an accepted model is for the owner too, unlike what it writes when all is saved.
	const at = "2026-12-20T10:00:00Z";
	const reason = {id: "reason", author: agent, createdAt: at};
	const stage = to => [{kind: "stage", from: "saving", to, createdAt: at}];
	assert.deepEqual(modelConversation([reason], null, stage("modeling")), [reason]);
	assert.deepEqual(modelConversation([reason], null, stage("saved")), []);
});

test("the steps of a 3D model show the agent's check only when it is on", () => {
	assert.ok(!modelSteps("modeling", DRAWN).steps.includes("model_check"));
	assert.ok(modelSteps("modeling", FULL).steps.includes("model_check"));
	for (const stage of ["planning", "parts", "modeling"]) {
		const {steps, current} = modelSteps(stage, DRAWN);
		assert.equal(steps[current], "modeling");
	}
	const {steps, current} = modelSteps("saved", FULL);
	assert.equal(current, steps.length);
	assert.deepEqual(modelSteps("brief", {briefed: true}).steps, ["idea", "brief", "modeling", "model_review", "saving"], "nobody draws");
	assert.deepEqual(modelSteps("idea", {}, {isAnimation: true}).steps, ["idea", "finding", "source_review", "animating", "animation_review", "saving_animation"]);
	assert.deepEqual(modelSteps("idea", {}, {isSet: true}).steps, ["idea", "asset_plan", "assets"]);
});

test("a set has one shared reference, then independent models with their own reviews", () => {
	const expected = ["idea", "references", "references_review", "asset_plan", "assets"];
	for (const [current, stage] of expected.entries()) {
		assert.deepEqual(modelSteps(stage, FULL, {isSet: true}), {steps: expected, current});
	}
	// Nobody plans a variant: it repeats the assets of the original.
	assert.deepEqual(modelSteps("assets", FULL, {isSet: true, variantOf: "DOM-1"}), {
		steps: ["idea", "references", "references_review", "assets"], current: 3,
	});
	const set = {isSet: true, stage: "assets", assignee: null, questionId: null};
	assert.equal(modelStartTab(set), "assets");
	assert.equal(modelStartTab({...set, stage: "saved"}), "assets");
	assert.equal(modelWaitsFor(set, "owner"), false);
	assert.equal(modelWaitsFor({...set, questionId: "q"}, "owner"), true);
	const asset = ["references", "modeling", "model_check", "model_review", "saving"];
	assert.deepEqual(modelSteps("modeling", FULL, {setIdentifier: "DOM-1"}), {steps: asset, current: 1});
	assert.deepEqual(modelSteps("modeling", {checked: true}, {setIdentifier: "DOM-1"}), {steps: asset.slice(1), current: 0}, "nobody draws");
	// A person sees the drawing of one asset only when they have sent it back.
	assert.deepEqual(modelSteps("references_review", FULL, {setIdentifier: "DOM-1"}), {steps: ["references", "references_review", ...asset.slice(1)], current: 1});
});

test("references end at the review, and an animation made from them opens on them", () => {
	const route = ["idea", "references", "references_review"];
	for (const [current, stage] of [...route, "saved"].entries()) {
		assert.deepEqual(modelSteps(stage, FULL, {isReference: true}), {steps: route, current});
	}
	const drawn = {parts: [], versions: [{stage: "references"}]};
	assert.equal(modelStartTab({...drawn, stage: "saved"}), "references");
	assert.equal(modelStartTab({...drawn, stage: "finding"}), "references");
	assert.equal(modelStartTab({...drawn, stage: "motion_references", versions: [{stage: "finding"}, ...drawn.versions]}), "finding");
	assert.ok(!modelUndo("saved", "references_review", true).outcome.includes("project"));
});

test("the list shows a set in place of its assets, and the set waits for a person with them", () => {
	const set = {identifier: "DOM-1", setIdentifier: null, stage: "assets", assignee: null, questionId: null};
	const asset = {...set, identifier: "DOM-2", setIdentifier: "DOM-1", stage: "model_review", assignee: {id: "anya"}};
	const single = {...set, identifier: "DOM-3", stage: "saved"};
	assert.deepEqual(modelList([set, asset, single], "anya"), [
		{model: set, waitingAssets: 1, waits: true},
		{model: single, waitingAssets: 0, waits: false},
	]);
	assert.equal(modelList([set, asset], "boris")[0].waits, false);
	assert.equal(modelList([{...set, questionId: "q"}], "boris")[0].waits, true);
});

test("an asset is shown by its latest model, from an angle if there is such a picture", () => {
	const file = (id, fileName, contentType) => ({id, fileName, contentType, url: `/${id}`, downloadUrl: `/${id}`});
	const files = [file("t", "turntable.mp4", "video/mp4"), file("f", "front.png", "image/png"), file("q", "three-quarter.png", "image/png")];
	const version = (...ids) => ({stage: "modeling", body: ids.map(id => `![](attachment:${id})`).join("\n")});
	const drawn = {stage: "references", body: "![](attachment:f)"};
	const shared = {...drawn, ofSet: true};
	assert.equal(modelPicture([shared, version("t", "f", "q"), version("f")], files).id, "q");
	assert.equal(modelPicture([version("t", "f")], files).id, "f");
	assert.equal(modelPicture([version("t")], files).id, "t");
	assert.equal(modelPicture([drawn, shared], files).id, "f", "its own drawing until it is built");
	assert.equal(modelPicture([shared], files), undefined);
});

test("asset requests preserve each line, count only nonempty items and never truncate", () => {
	assert.deepEqual(assetList("", 4), {requestedAssets: [], remaining: 4, error: null});
	assert.deepEqual(assetList("  Kettle, copper  \r\n\n Mug ", 3), {
		requestedAssets: ["Kettle, copper", "Mug"], remaining: 1, error: null,
	});
	assert.equal(assetList("Kettle", 1).remaining, 0);
	assert.ok(assetList("Kettle\nMug", 1).error);
	assert.ok(assetList("z".repeat(2001), 2).error);
});

test("taking a decision back is called by what was decided", () => {
	assert.equal(modelUndo("saving", "model_review").button, "Undo acceptance");
	assert.equal(modelUndo("planning", "model_review").button, "Undo requested changes");
	assert.equal(modelUndo("references", "references_review").button, "Undo requested changes");
	assert.equal(modelUndo("references", "idea").button, "Back to the description");
	assert.equal(modelUndo("parts", "references_review").button, "Undo reference acceptance");
});

test("a 3D model waits for its author to judge it, and for anybody when an agent asks", () => {
	const model = {stage: "references_review", assignee: {id: "anya"}, questionId: null};
	assert.ok(modelWaitsFor(model, "anya"));
	assert.ok(!modelWaitsFor(model, "boris"));
	assert.ok(!modelWaitsFor({...model, stage: "modeling", assignee: {id: "claude"}}, "anya"));
	assert.ok(modelWaitsFor({...model, stage: "modeling", assignee: {id: "claude"}, questionId: "q"}, "anya"));
	assert.ok(modelWaitsFor({...model, stage: "modeling", assignee: null}, "boris"));
	assert.ok(!modelWaitsFor({...model, stage: "saved", assignee: null}, "anya"));
});

test("an imported upload never asks for a publication or translation decision", () => {
	const imported = {imported: true, stage: "publication", posts: [{publishedAt: "2026-12-01T12:00:00Z"}]};
	assert.equal(waitsFor(imported, "anya"), false);
	assert.equal(waitsFor({...imported, posts: [{publishedAt: null}]}, "anya"), false);
	assert.equal(waitsFor({...imported, imported: false, posts: [...imported.posts, {publishedAt: null}]}, "anya"), true);
});

test("a video goes past the stages that are off", () => {
	const stages = (...on) => ["brief", "brief_review", "production", "video_check", "review", "localization", "publication"].map(stage => ({stage, enabled: on.includes(stage)}));
	assert.deepEqual(enabledStages(stages("brief_review", "production", "review")), ["production", "review"]);
	assert.equal(nextStage("idea", {stages: stages("production", "publication")}), "production");
	assert.equal(nextStage("brief", {stages: stages("production", "publication")}), "production");
	assert.equal(nextStage("production", {stages: stages("production")}), "published");
	const checked = {stages: stages("production", "video_check", "review", "publication")};
	assert.equal(nextStage("production", checked), "video_check");
	assert.equal(nextStage("video_check", checked), "review");
	assert.equal(nextStage("production", {stages: stages("production", "video_check", "publication")}), "publication");
	// To be translated a video goes only when its owner sends it, and comes back to the publication.
	assert.deepEqual(enabledStages(stages("production", "localization")), ["production"]);
	const translated = {stages: stages("review", "production", "localization", "publication")};
	assert.equal(nextStage("review", translated), "publication");
	assert.equal(nextStage("localization", translated), "publication");

	const way = (...on) => routeSteps(on, stage => (stage === "publication" ? null : stage)).map(step => step.at);
	assert.deepEqual(way("brief", "publication"), ["idea", "brief", "publication", "published"]);
	// One return is shown, at the first check there is.
	assert.deepEqual(way("brief", "brief_review", "production", "review"), [
		"idea", "brief", "brief_review", "brief", "brief_review", "production", "review", "published",
	]);
	assert.deepEqual(way("production", "video_check", "review"), [
		"idea", "production", "video_check", "production", "video_check", "review", "published",
	]);
	assert.deepEqual(way("production", "review"), ["idea", "production", "review", "production", "review", "published"]);
	assert.equal(routeSteps(["publication"], () => null)[1].text, "Publication: nobody assigned");
});

test("a translation of an earlier accepted version is not published", () => {
	const version = (number, language = null) => ({id: `v${number}`, number, language});
	const versions = [version(5), version(4, "de"), version(3, "de"), version(2), version(1)];
	const video = {versions, acceptedVersionId: "v2"};
	assert.equal(readyVersion(video, null).number, 2);
	assert.equal(readyVersion(video, "de").number, 4);
	assert.equal(readyVersion(video, "es"), undefined);
	assert.equal(readyVersion({...video, acceptedVersionId: "v5"}, "de"), undefined);
	assert.equal(readyVersion({...video, acceptedVersionId: null}, "de"), undefined);
});

test("the calendar starts on Monday, and a moved video keeps its time", () => {
	const days = monthDays(2026, 10); // November 2026 starts on Sunday
	assert.equal(dayOf(days[0]), "2026-10-26");
	assert.equal(dayOf(days.at(-1)), "2026-12-06");
	assert.equal(days.length, 42);
	const evening = new Date(2026, 10, 3, 18, 30).toISOString();
	assert.equal(toLocalInput(moveToDay(evening, "2026-12-01")), "2026-12-01T18:30");
	assert.equal(toLocalInput(moveToDay(null, "2026-12-01")), "2026-12-01T12:00");
	assert.ok(isLate({stage: "review", publishAt: evening, posts: []}, Date.parse(evening) + 1));
	assert.ok(!isLate({stage: "published", publishAt: evening, posts: []}, Date.parse(evening) + 1));
	assert.ok(!isLate({stage: "review", publishAt: null, posts: []}));
});

test("a scheduled YouTube post has a calendar slot without asking a person to publish it", () => {
	const publishAt = "2026-12-17T17:00:00Z";
	const video = {stage: "publication", publishAt, posts: [{scheduledAt: publishAt, publishedAt: null}]};
	assert.ok(scheduledOnYoutube(video));
	assert.ok(!isOut(video));
	assert.ok(!waitsFor(video, "anya"));
	assert.ok(waitsFor({...video, stage: "localization"}, "anya"));
	assert.equal(releaseAt(video), publishAt);
	assert.ok(waitsFor({...video, questionId: "q"}, "anya"));
	const published = {...video, stage: "published", posts: [{scheduledAt: null, publishedAt: "2026-12-17T17:01:00Z"}]};
	assert.ok(!scheduledOnYoutube(published));
	assert.ok(isOut(published));
	assert.equal(releaseAt(published), "2026-12-17T17:01:00Z");
	assert.deepEqual(calendarDates(video), [publishAt]);
	const other = {publishedAt: "2026-12-10T09:00:00Z", scheduledAt: null};
	assert.deepEqual(calendarDates({...video, posts: [other, ...video.posts]}), [other.publishedAt, publishAt]);
	assert.ok(waitsFor({...video, posts: [...video.posts, {publishedAt: null, scheduledAt: null}]}, "anya"));
});

test("a video out on one platform has the date it came out, not the planned one", () => {
	const publishAt = "2026-12-14T12:00:00Z";
	const planned = {stage: "publication", publishAt, posts: [{publishedAt: null}, {publishedAt: null}]};
	assert.ok(!isOut(planned));
	assert.equal(releaseAt(planned), publishAt);
	const early = {...planned, posts: [{publishedAt: "2026-12-10T09:00:00Z"}, {publishedAt: "2026-12-09T09:00:00Z"}, {publishedAt: null}]};
	assert.ok(isOut(early));
	assert.equal(releaseAt(early), "2026-12-09T09:00:00Z");
	assert.ok(!isLate(early, Date.parse(publishAt) + 1));
	// The publication may be switched off in the project: then the posts have no dates.
	assert.equal(releaseAt({stage: "published", publishAt, posts: [{publishedAt: null}]}), publishAt);
});

test("timecodes in comments open the version at that second", () => {
	assert.equal(timecode(7.9), "0:07");
	assert.equal(timecode(3723), "1:02:03");
	const found = value => {
		const tree = {type: "root", children: [{type: "text", value}]};
		remarkTimecodes()(tree);
		assert.equal(tree.children.map(node => node.value ?? node.children[0].value).join(""), value);
		return tree.children.filter(node => node.type === "timecode").map(node => node.data.hProperties.value);
	};
	assert.deepEqual(found("v2 0:07 — trim this\nv12 1:02:03 and V1 12:30."), ["2:7", "12:3723", "1:750"]);
	assert.deepEqual(found("at 12:30 comes v2, mv2 0:07, v2 0:75"), []);
});

const automation = {
	paused: false,
	maxParallel: 2,
	maxPerProject: null,
	maxRunsPerDay: 20,
	maxHeavy: 1,
	heavyAuto: false,
	heavyMinutes: 60,
	memoryGuard: false,
	agents: [{id: "claude", enabled: true, model: "", effort: "", mode: ""}],
	projects: ["site"],
	pushMain: [],
	path: [
		{kind: "groom", statusId: "a-backlog", who: "lead", agentId: "claude", progressId: null, toId: "a-todo", returnId: null},
		{kind: "work", statusId: "a-todo", who: "performer", agentId: "claude", progressId: null, toId: "a-review", returnId: null},
	],
	usualPath: true,
	computerId: null,
	projectComputers: {},
	projectHelpers: {},
};
const report = {id: "claude", installed: true, modes: ["auto"], efforts: [], models: [], running: []};
const computer = {version: "1", agents: [report], projects: ["site"], reportedAt: "", online: true};

test("a page that waits for an agent says what keeps it from starting", () => {
	const trouble = (changes, from = computer) => agentTrouble({automation: {...automation, ...changes}, computer: from}, "claude", "site");
	assert.equal(trouble({}), null);
	assert.match(trouble({}, null), /app is not connected/);
	assert.match(trouble({}, {...computer, online: false}), /offline/);
	assert.match(trouble({}, {...computer, agents: []}), /agent is not connected/);
	assert.match(trouble({}, {...computer, agents: [{...report, installed: false}]}), /program was not found/);
	assert.match(trouble({agents: [{...automation.agents[0], enabled: false}]}), /turned off/);
	assert.match(trouble({projects: []}), /not open to agents/);
	assert.equal(trouble({}, {...computer, projects: []}), null, "a project without a folder runs in the home folder");
	const creating = from => agentTrouble({automation, computer: from}, "claude", "site", true);
	assert.equal(creating(computer), null);
	assert.match(creating({...computer, projects: []}), /Choose the project folder/);
	assert.match(trouble({paused: true}), /paused/);
	assert.match(agentTrouble({automation: null, computer}, "claude", "site"), /turned off/);
});

test("an agent out of its subscription limit says when it is back", () => {
	const at = (from, ms) => new Date(from.getTime() + ms);
	const noon = new Date(2026, 11, 20, 12);
	const limited = (until, known = true) => ({...computer, agents: [{...report, limit: {until: until.toISOString(), known}}]});
	mock.timers.enable({apis: ["Date"], now: noon});
	try {
		const until = new Date(2026, 11, 20, 18, 40);
		assert.equal(backText(limitOf(limited(until), "claude")), "will be back at 18:40");
		assert.equal(backText(limitOf(limited(until, false), "claude")), "will try again at 18:40");
		assert.match(backText(limitOf(limited(new Date(2026, 11, 23, 5, 22)), "claude")), /^will be back on December 23.* 05:22$/);
		assert.equal(limitOf(limited(at(noon, -1000)), "claude"), null, "the limit has reset");
		assert.equal(limitOf({...limited(until), online: false}, "claude"), null);
		assert.equal(limitOf(computer, "claude"), null, "an older app says nothing");
		assert.equal(agentTrouble({automation, computer: limited(until)}, "claude", "site"), "The subscription limit is used up, the agent will be back at 18:40.");
	} finally {
		mock.timers.reset();
	}
	assert.equal(inputOf(automation).agents[0].fallbackId, null, "an older API does not know who stands in");
});

test("with several computers a project is judged by the one it is given to", () => {
	const mac = {...computer, id: "mac", name: "MacBook", main: true};
	const pc = {...computer, id: "pc", name: "Gaming", main: false, projects: [], agents: [{...report, installed: false, models: ["big"], running: ["DOM-1"]}]};
	const state = {automation: {...automation, computerId: "mac", projectComputers: {game: "pc"}, projects: ["site", "game"]}, computer: mac, computers: [mac, pc]};
	assert.equal(computerOf(state, "game"), pc);
	assert.equal(computerOf(state, "site"), mac);
	assert.equal(computerOf(state), mac);
	assert.equal(agentTrouble(state, "claude", "site"), null);
	assert.match(agentTrouble(state, "claude", "game"), /“Gaming”.*program was not found/);
	const resting = {...mac, pausedAt: "2026-12-24T10:00:00Z"};
	assert.match(agentTrouble({...state, computer: resting, computers: [resting, pc]}, "claude", "site"), /“MacBook”.*paused/);
	assert.deepEqual(readyAgents(state).map(agent => agent.id), ["claude"]);
	assert.deepEqual(readyAgents(state, "game"), []);
	const shared = (leases, projects = ["game"]) => {
		const helped = {...mac, leases, projects};
		return {...state, automation: {...state.automation, projectHelpers: {game: ["mac"]}}, computers: [helped, {...pc, leases: true}]};
	};
	assert.equal(agentTrouble(shared(true), "claude", "game"), null, "one of the computers that share it is enough");
	assert.match(agentTrouble(shared(false), "claude", "game"), /“Gaming”/, "its app cannot share yet");
	assert.match(agentTrouble(shared(true, []), "claude", "game"), /“Gaming”/, "nor can one without a folder help");
	const both = commonReport([mac, pc], "claude");
	assert.deepEqual([both.installed, both.models, both.running], [true, ["big"], ["DOM-1"]]);
	assert.deepEqual(commonReport([mac, {...pc, online: false}], "claude").running, [], "what a silent computer did is over");
	assert.equal(commonReport([mac], "codex"), undefined);
});

test("what the API sets itself is not sent back with the settings", () => {
	assert.deepEqual(Object.keys(inputOf({...automation, afterTestingId: "a-review", groom: {}})).sort(),
		["agents", "computerId", "heavyAuto", "heavyMinutes", "maxHeavy", "maxParallel", "maxPerProject", "maxRunsPerDay", "memoryGuard", "projectComputers", "projectHelpers", "projects", "pushMain"]);
});

test("the status of an agent is shown only where the agent takes issues", () => {
	const statuses = [["todo"], ["claude", "a"], ["codex", "b"]].map(([id, agentId], position) => ({id, name: id, type: "unstarted", position, agentId}));
	const ids = (...where) => statusesFor(statuses, ...where).map(status => status.id);
	assert.deepEqual(ids({agentIds: ["b"]}), ["todo", "codex"]);
	assert.deepEqual(ids({agentIds: []}), ["todo"]);
	assert.deepEqual(ids(null), ["todo"], "an issue without a project");
	assert.deepEqual(ids({agentIds: []}, "claude"), ["todo", "claude"], "the one it is in stays");
	const lines = list => list.filter(startsBlock).map(status => status.id);
	assert.deepEqual(lines([...statuses, {id: "done"}]), ["claude", "done"], "a line above the agents and one below");
	assert.deepEqual(lines(statuses.slice(1)), [], "no line at the edge of the menu");
});

test("statuses of the same name are one group, and the list starts with done", () => {
	const statuses = (prefix, names) => names.map(([name, type], position) => ({id: `${prefix}-${position}`, name, type, position}));
	const merged = mergeStatuses([
		...statuses("a", [
			["Backlog", "backlog"],
			["Todo", "unstarted"],
			["In Progress", "started"],
			["Testing", "started"],
			["In Review", "started"],
			["Done", "completed"],
			["Canceled", "canceled"],
		]),
		...statuses("b", [
			["Todo", "unstarted"],
			["In Progress", "started"],
			["Done", "completed"],
			["Canceled", "canceled"],
		]),
	]);
	const names = list => list.map(status => status.name);
	assert.deepEqual(names(merged), ["Backlog", "Todo", "In Progress", "Testing", "In Review", "Done", "Canceled"]);
	assert.deepEqual(names(listOrder(merged)), ["Done", "In Review", "Testing", "In Progress", "Todo", "Backlog", "Canceled"]);
});

test("a started status knows its step among the started ones of the workspace", () => {
	const statuses = ["unstarted", "started", "started", "completed"].map((type, position) => ({id: `${position}`, name: type, type, position}));
	assert.deepEqual(statuses.map(status => startedStep(status, statuses)), [undefined, {index: 0, count: 2}, {index: 1, count: 2}, undefined]);
	assert.equal(startedStep(statuses[1], undefined), undefined);
});

test("the grids of label icons are 16 by 16 cells with a margin", () => {
	for (const [icon, rows] of Object.entries(labelGrids)) {
		assert.ok(icon in labelIcons, icon);
		assert.equal(rows.length, 16, icon);
		for (const row of rows) assert.match(row, /^\.[.#+]{14}\.$/, icon);
		assert.equal(rows[0] + rows[15], ".".repeat(32), icon);
	}
});

test("a portrait is 16 by 16 cells in known colours and doubles to 32 by 32", () => {
	for (const rows of [face, shoulders, ...hairstyles.map(headOf)]) {
		assert.equal(rows.length, 16);
		for (const row of rows) assert.match(row, /^[.fhsd]{16}$/);
		assert.equal(doubled(rows).length, 32);
		for (const row of doubled(rows)) assert.match(row, /^[.fhsd]{32}$/);
	}
	for (const row of hairstyles.flat()) assert.equal(row.length, 16);
});

test("a person keeps the look, and every look comes up", () => {
	assert.deepEqual(lookOf("0193b5a0-7c1e"), lookOf("0193b5a0-7c1e"));
	const looks = Array.from({length: 500}, (_, index) => lookOf(`0193b5a0-7c1e-${index}`));
	assert.equal(new Set(looks.map(look => look.hairstyle)).size, hairstyles.length);
	assert.equal(new Set(looks.map(look => look.colors.f)).size, skins.length);
	assert.equal(new Set(looks.map(look => look.colors.s)).size, clothes.length);
});

test("a total tells its change, a sum the last 30 days, a day itself", () => {
	const metric = (platform, id) => platformMetrics[platform].find(item => item.id === id);
	const wishlists = metric("steam", "wishlists");
	const read = (...input) => Object.values(summary(...input, "2026-12-12")).map(text => text.replace(/\s/g, " "));
	assert.deepEqual(read(wishlists, [["2026-10-01", 50], ["2026-11-12", 1000], ["2026-12-11", 1250]]), ["1,250", "+250 in 30 days"]);
	assert.deepEqual(read(wishlists, [["2026-12-09", 10], ["2026-12-11", 7]]), ["7", `−3 since ${formatDay("2026-12-09").replace(/\s/g, " ")}`]);
	assert.equal(read(wishlists, [["2026-12-11", 7]])[0], "7");
	// Days without sales do not come: an old sale is not of the last 30 days.
	const units = metric("steam", "units");
	assert.deepEqual(read(units, [["2026-10-01", 5], ["2026-12-01", 2], ["2026-12-05", 1]]), ["3", "in 30 days"]);
	assert.deepEqual(read(units, [["2026-10-01", 5]]), ["0", "in 30 days"]);
	assert.equal(read(metric("roblox", "retention_d1"), [["2026-12-10", 24.46]])[0], "24.5%");
	assert.equal(formatValue(metric("steam", "revenue"), 39.4).replace(/\s/g, " "), "$39");
});

test("a day without sales is zero, a day without a measurement is a gap", () => {
	const points = [["2026-12-08", 2], ["2026-12-10", 4]];
	const values = kind => everyDay({id: "x", name: "X", kind}, points, "2026-12-12").map(item => item.value);
	assert.deepEqual(values("sum"), [2, 0, 4, 0]);
	assert.deepEqual(values("total"), [2, null, 4]);
	assert.equal(shiftDay("2026-03-01", -1), "2026-02-28");
	assert.ok(collects("steam") && !collects("itch"));
});

test("files of a new issue stand in its text by number until it is created", () => {
	const picture = fileMarkdown(1, "shot.png", "image/png");
	const log = fileMarkdown(12, "a](http://x)[b.log", "");
	assert.equal(picture, "![shot.png](attachment:1)");
	assert.equal(log, "[a\\](http://x)\\[b.log](attachment:12)");

	assert.deepEqual(insertBlocks("", 0, 0, [picture]), {text: `${picture}\n\n`, caret: picture.length + 2});
	const {text} = insertBlocks("Do this", 2, 3, [picture, log]);
	assert.equal(text, `Do\n\n${picture}\n\n${log}\n\nthis`);
	assert.equal(insertBlocks("Do\n\nthis", 2, 2, [log]).text, `Do\n\n${log}\n\nthis`);

	assert.ok(namesFile(text, 1) && namesFile(text, 12) && !namesFile(text, 2));
	assert.equal(withoutFile(text, 1), `Do\n\n${log}\n\nthis`);
	assert.equal(withoutFile(withoutFile(text, 12), 1), "Do\n\nthis");
	assert.equal(
		withIds(`${picture} ${log} (attachment:3)`, new Map([[1, "aa"], [12, "bb"]])),
		"![shot.png](attachment:aa) [a\\](http://x)\\[b.log](attachment:bb) (attachment:3)"
	);
});

test("the sign of every network is a 16 × 16 grid with air around it", () => {
	assert.deepEqual(Object.keys(channelGrids).sort(), linkChannels.filter(channel => channel !== "website").sort());
	for (const [channel, rows] of Object.entries(channelGrids)) {
		assert.equal(rows.length, 16, channel);
		for (const row of rows) assert.match(row, /^\.[.#+]{14}\.$/, channel);
		for (const row of [rows[0], rows[15]]) assert.equal(row, ".".repeat(16), channel);
	}
});

test("an address of a contact opens the page of its network", () => {
	assert.equal(channelHref("telegram", "@anna"), "https://t.me/anna");
	assert.equal(channelHref("telegram", "t.me/anna"), "https://t.me/anna");
	assert.equal(channelHref("youtube", "https://youtube.com/@anna"), "https://youtube.com/@anna");
	assert.equal(channelHref("email", "anna@example.com"), "mailto:anna@example.com");
	assert.equal(channelHref("whatsapp", "+7 (900) 123-45-67"), "https://wa.me/79001234567");
	assert.equal(channelHref("phone", "+7 (900) 123-45-67"), "tel:+79001234567");
	assert.equal(channelHref("reddit", "anna"), "https://www.reddit.com/user/anna");
	assert.equal(channelHref("reddit", "r/godot"), "https://www.reddit.com/r/godot");
	assert.equal(channelHref("website", "example.com"), "https://example.com");
	assert.equal(channelHref("discord", "anna"), null);
	// Text of other people never becomes a link with a scheme of its own.
	for (const channel of Object.keys(channelNames)) {
		const href = channelHref(channel, "javascript:alert(1)");
		assert.ok(href === null || /^(https|mailto|tel):/.test(href), `${channel}: ${href}`);
	}
	assert.equal(channelText("https://www.youtube.com/@anna/"), "youtube.com/@anna");
});

test("a conversation tells who wrote last and what it came to", () => {
	const last = (direction, status, text = "Hi,\n\nthis is Anna") => preview({lastMessage: {direction, status, text}});
	assert.equal(last("in", null), "Reply: Hi, this is Anna");
	assert.equal(last("out", "read"), "We: Hi, this is Anna");
	assert.equal(last("out", "draft"), "Draft: Hi, this is Anna");
	assert.equal(preview({lastMessage: null}), "No messages");
	assert.equal(resultOf("no_reply"), "no_reply");
	assert.equal(resultOf("waiting"), null);
	assert.equal(Object.keys(stateNames).length, 7);
});

test("the project follows only the selected steps, including a wait for 3D assets", () => {
	const solo = {artistId: "a", workers: [], taskWorkers: [], reviewerId: null, results: []};
	const team = {workers: ["c"], taskWorkers: ["c", "c"], reviewerId: "c", results: ["first"]};
	const active = build => {
		const {steps, current} = buildSteps(build);
		return steps[current];
	};
	assert.deepEqual(buildSteps({...solo, stage: "building"}).steps, [
		"References", "Review the references", "Building the project", "Recording the demo",
	]);
	assert.deepEqual(buildSteps({...solo, artistId: null, stage: "building"}), {
		steps: ["Building the project", "Recording the demo"], current: 0,
	});
	assert.deepEqual(buildSteps({...team, analystId: "a", stage: "analysis_review"}), {
		steps: ["Market analysis", "Choose a direction", "Work plan", "Working on tasks", "Building the project", "Build evaluation", "Recording the demo"],
		current: 1,
	});
	assert.equal(buildSteps({...solo, analystId: "a", stage: "references"}).current, 2);
	assert.equal(active({...team, stage: "assets"}), "Working on tasks");
	assert.equal(active({...team, results: ["first", "second"], stage: "assets"}), "Building the project");
	assert.equal(active({...team, stage: "review"}), "Build evaluation");
	assert.equal(active({...solo, stage: "done"}), undefined);
	assert.deepEqual(modelSteps("modeling", FULL, {automatic: true}), {steps: ["references", "modeling"], current: 1});
	assert.equal(modelSteps("saved", DRAWN, {automatic: true}).current, 2);
});

test("the project scene follows the current turn, even when one agent does every step", () => {
	const build = {assignee: {id: "a"}, taskWorkers: ["a", "b", "a"], results: []};
	for (const [stage, text] of Object.entries({
		analysis: "is researching the market",
		references: "is drawing references",
		planning: "is writing the work plan",
		worker: "is working on task 1 of 3",
		building: "is building the project",
		review: "is checking the build",
		demo: "is recording the demo",
	})) {
		assert.deepEqual(buildActivity({...build, stage}), {stage, agentId: "a", text});
	}
	assert.deepEqual(buildActivity({...build, stage: "worker", assignee: {id: "b"}, results: ["first"]}), {
		stage: "worker", agentId: "b", text: "is working on task 2 of 3",
	});
	for (const stage of ["analysis_review", "references_review"]) {
		const activity = buildActivity({...build, stage, assignee: {id: "creator"}});
		assert.equal(activity.stage, stage);
		assert.equal(activity.agentId, null);
	}
	assert.equal(buildActivity({...build, stage: "review", questionId: "q"}), null);
	assert.equal(buildActivity({...build, stage: "done"}), null);
});

test("the 3D scene follows unfinished models and the agent working on them", () => {
	const build = {stage: "assets", assignee: {id: "worker"}, modelArtistId: "artist", modelerId: "modeler"};
	const models = [{stage: "saved"}, {stage: "references"}];
	assert.deepEqual(buildActivity({...build, models}), {
		stage: "concept", agentId: "artist", text: "is sketching the 3D model",
	});
	models[1].stage = "modeling";
	assert.deepEqual(buildActivity({...build, models}), {
		stage: "assets", agentId: "modeler", text: "is making the 3D model",
	});
	assert.equal(buildActivity({...build, models, modelerId: null}).agentId, "worker");
	models[1].questionId = "q";
	assert.equal(buildActivity({...build, models}), null);
});

test("each project type needs a scope, with a free choice independent of the suggested examples", () => {
	for (const type of ["game", "site", "app", "other"]) {
		assert.deepEqual(buildScopes[type].map(item => item.value), ["small", "medium", "large", "custom"]);
		assert.equal(scopeText(type, null, "old choice"), null);
		assert.equal(scopeText(type, "custom", "   "), null);
		assert.equal(scopeText(type, "custom", "  My option  "), "My option");
		for (const option of buildScopes[type].slice(0, 3)) {
			assert.equal(scopeText(type, option.value, "old choice"), option.label + ". " + option.detail);
		}
	}
	assert.match(scopeText("game", "large", ""), /For example, a campaign of 3–5 hours or online matches/);
	assert.doesNotMatch(scopeText("site", "large", ""), /hours|campaign/);
	assert.equal(scopeText(null, "large", ""), null);
});

test("only agents with work ahead can be replaced, and only the changes are sent", () => {
	const build = {
		stage: "references", analystId: "analyst", artistId: "artist", builderId: "lead", reviewerId: "judge",
		workers: ["a", "b"], taskWorkers: [], results: [], models: [], assignee: {id: "artist"},
		allowModels: true, modelArtistId: "artist", modelerId: null,
	};
	const keys = value => buildRoles({...build, ...value}).map(role => role.key);
	const active = value => buildRoles({...build, ...value}).filter(role => role.active).map(role => role.key);
	assert.deepEqual(keys({}), ["artistId", "builderId", "worker0", "worker1", "modelArtistId", "modelerId", "reviewerId"]);
	assert.equal(keys({stage: "analysis_review"})[0], "analystId");
	assert.deepEqual(active({}), ["artistId"]);
	const planned = {taskWorkers: ["b", "a", "b"], results: ["done"]};
	assert.deepEqual(active({...planned, stage: "worker"}), ["worker0"]);
	assert.ok(keys({...planned, stage: "assets"}).includes("worker1"));
	assert.deepEqual(active({...planned, stage: "assets", models: [{stage: "references"}, {stage: "saved"}]}), ["modelArtistId"]);
	assert.deepEqual(keys({stage: "building", allowModels: false, reviewerId: null}), ["builderId"]);
	assert.deepEqual(keys({stage: "demo"}), ["builderId"]);
	assert.deepEqual(keys({stage: "done"}), []);

	assert.deepEqual(buildAgents(build, {artistId: "artist"}), {});
	assert.deepEqual(buildAgents(build, {artistId: "new", worker1: "c"}), {artistId: "new", workers: ["a", "c"]});
	// A builder with a plan of its own has no separate worker to choose.
	const solo = {...build, workers: ["lead"]};
	assert.ok(!buildRoles(solo).some(role => role.key === "worker0"));
	assert.deepEqual(buildAgents(solo, {builderId: "new"}), {builderId: "new", workers: ["new"]});
});

test("the selected scope sets the solo builder's plan and review defaults", () => {
	const {workers, maxWorkers, review} = buildDefaults("large", "b");
	assert.deepEqual({workers, maxWorkers, review}, {workers: ["b"], maxWorkers: 6, review: true});
	const setup = {builderId: "b", workers, maxWorkers, reviewerId: review ? "b" : null};
	assert.deepEqual(plannedStages(setup), [
		{stage: "planning", by: ["b"]},
		{stage: "worker", by: ["b"]},
		{stage: "building", by: ["b"]},
		{stage: "review", by: ["b"]},
		{stage: "demo", by: ["b"]},
	]);
	assert.deepEqual(buildDefaults("small", "b"), {workers: [], maxWorkers: 2, review: false});
	assert.deepEqual(buildDefaults("medium", "b"), {workers: ["b"], maxWorkers: 3, review: true});
	assert.deepEqual(buildDefaults("custom", "b"), {workers: ["b"], maxWorkers: 6, review: true});
});

test("a new project shows the stages it is set up for and who does each", () => {
	const solo = {
		analystId: null, artistId: null, builderId: "b", workers: [], maxWorkers: 0, reviewerId: null,
		allowModels: false, modelArtistId: null, modelerId: null,
	};
	assert.deepEqual(plannedStages(solo), [{stage: "building", by: ["b"]}, {stage: "demo", by: ["b"]}]);
	assert.deepEqual(
		plannedStages({...solo, analystId: "a", artistId: "c", workers: ["x", "y"], maxWorkers: 2, reviewerId: "r", allowModels: true, modelArtistId: "c"}),
		[
			{stage: "analysis", by: ["a"]},
			{stage: "analysis_review", by: []},
			{stage: "references", by: ["c"]},
			{stage: "references_review", by: []},
			{stage: "planning", by: ["b"]},
			{stage: "worker", by: ["x", "y"]},
			{stage: "building", by: ["b"]},
			{stage: "assets", by: ["c", "b"]},
			{stage: "review", by: ["r"]},
			{stage: "demo", by: ["b"]},
		]
	);
	assert.deepEqual(plannedStages({...solo, allowModels: true, modelArtistId: "b"}).at(1), {stage: "assets", by: ["b"]});
});

test("an issue may require the system of a computer and its tags", () => {
	const mac = {id: "mac", name: "MacBook", os: "macos", tags: ["Blender"], leases: true, agents: [], projects: []};
	const pc = {id: "pc", name: "Gaming", os: "windows", tags: ["Unreal 5.9", "blender"], leases: true, agents: [], projects: []};
	const old = {id: "old", name: "Old", os: null, agents: [], projects: []};
	const computers = [pc, mac, old];
	const names = item => item.computers.map(computer => computer.id);
	assert.deepEqual(requirementsOf(computers).map(item => [item.name.toLowerCase(), names(item)]), [
		["macos", ["mac"]], ["windows", ["pc"]], ["blender", ["pc", "mac"]], ["unreal 5.9", ["pc"]],
	]);
	const state = {automation: {projectComputers: {game: "mac"}, projectHelpers: {game: ["pc"]}}, computer: mac, computers};
	const able = (...requires) => ableComputers(state, "game", requires).map(computer => computer.id);
	assert.deepEqual(able(), ["mac", "pc"]);
	assert.deepEqual(able("WINDOWS", "unreal 5.9"), ["pc"]);
	assert.deepEqual(able("macOS", "Unreal 5.9"), []);
	assert.deepEqual(ableComputers(state, "site", ["Windows"]), [], "the project is not on that computer");
});

test("the hardware is told as far as it is known, and a chip with its own graphics once", () => {
	const specs = {osVersion: "27.0", arch: "arm64", cpu: "Apple M4 Max", cores: 16, memory: 64 * 1024 ** 3, gpu: "Apple M4 Max"};
	const text = specs => specsText(specs).replaceAll("\u00a0", " ");
	assert.equal(text(specs), "Apple M4 Max, 16 cores, 64 GB of memory");
	assert.equal(text({...specs, gpu: "RTX 5090"}), "Apple M4 Max, 16 cores, 64 GB of memory, RTX 5090");
});

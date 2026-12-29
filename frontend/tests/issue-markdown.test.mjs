import assert from "node:assert/strict";
import test from "node:test";
import {issueMarkdown} from "../lib/issue-markdown.ts";

const url = "https://example.com/w/acme/issue/DOM-12";
const person = {id: "p", name: "Ann", kind: "human"};
const agent = {id: "a", name: "Codex", kind: "app"};
const status = {type: "started", name: "In work"};
const bare = {
	identifier: "DOM-12", title: "Fix Vec<T>", description: "", status, priority: 0, assignee: null, creator: person,
	labels: [], project: null, parent: null, dueDate: null, createdAt: "2026-03-05T12:00:00Z",
};

test("an issue without anything set has only what is known about it", () => {
	assert.equal(
		issueMarkdown({issue: bare, children: [], comments: [], url}),
		`# DOM-12 Fix Vec\\<T>\n\n- **Status:** In work\n- **Created:** Mar 5, 2026, Ann\n- **Link:** <${url}>\n`
	);
});

test("properties, sub-issues and replies under their comments go to the file", () => {
	const issue = {
		...bare, description: "## Why\n\nIt breaks.", priority: 2, assignee: agent, role: {name: "Developer"},
		labels: [{name: "bug"}, {name: "ui"}], project: {name: "Site"}, client: {contact: {name: "Boris"}, deal: {identifier: "DOM-7", title: "A shop"}}, dueDate: "2026-04-01",
		parent: {identifier: "DOM-1", title: "Launch", status}, blockedBy: [{identifier: "DOM-3", title: "Design", status}],
	};
	const children = [
		{identifier: "DOM-13", title: "Test", status: {type: "completed", name: "Done"}},
		{identifier: "DOM-14", title: "Ship", status},
	];
	const at = "2026-03-06T12:00:00Z";
	const comments = [
		{id: "1", parentId: null, author: agent, body: "Which one?", createdAt: at},
		{id: "2", parentId: null, author: person, body: "Another thread", createdAt: at},
		{id: "3", parentId: "1", author: person, body: "The first", createdAt: at},
	];
	assert.equal(issueMarkdown({issue, children, comments, url}), `# DOM-12 Fix Vec\\<T>

Sub-issue of DOM-1 Launch

- **Status:** In work
- **Priority:** High
- **Assignee:** Codex (agent)
- **Role:** Developer
- **Labels:** bug, ui
- **Project:** Site
- **Client:** Boris, DOM-7 A shop
- **Waits for:** DOM-3 Design
- **Due date:** Apr 1, 2026
- **Created:** Mar 5, 2026, Ann
- **Link:** <${url}>

## Why

It breaks.

## Sub-issues

- [x] DOM-13 Test — Done
- [ ] DOM-14 Ship — In work

## Discussion

### Codex (agent) · Mar 6, 2026

Which one?

#### Ann · Mar 6, 2026

The first

### Ann · Mar 6, 2026

Another thread
`);
});

test("files lead to the issue: their own addresses do not work outside the site", () => {
	const text = issueMarkdown({
		issue: {...bare, description: "![A \\[red\\] button](attachment:0a-1)\n\nSee [log](attachment:0a-2) and [docs](https://example.com)."},
		children: [],
		comments: [{id: "1", parentId: null, author: person, body: "![](attachment:0a-3)", createdAt: bare.createdAt}],
		url,
	});
	assert.ok(text.includes(`[A \\[red\\] button](${url})\n\nSee [log](${url}) and [docs](https://example.com).`));
	assert.ok(text.includes(`[DOM-12](${url})`));
	assert.ok(!text.includes("attachment:"));
	assert.ok(!text.includes("!["));
});

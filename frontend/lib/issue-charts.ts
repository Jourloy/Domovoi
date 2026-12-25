import type {IssueOutcome, WorkedIssue} from "./api";
import {t} from "./language";

/** The way of issues from agents to outcomes and the price of their quality: what to draw, apart from how. */

/** In the order they stand in the chart. */
export const outcomes: {id: IssueOutcome; label: string; one: string}[] = [
	{id: "accepted", get label() { return t("Accepted at once"); }, get one() { return t("Accepted at once"); }},
	{id: "returned", get label() { return t("After sending back"); }, get one() { return t("Accepted after sending back"); }},
	{id: "waiting", get label() { return t("Waiting for an answer"); }, get one() { return t("Waiting for an answer"); }},
	{id: "open", get label() { return t("Not closed"); }, get one() { return t("Not closed"); }},
	{id: "canceled", get label() { return t("Canceled"); }, get one() { return t("Canceled"); }},
];

export type Node<Id = string> = {id: Id; name: string; count: number; y: number; height: number};
export type Link = {
	agent: Node;
	outcome: Node<IssueOutcome>;
	count: number;
	/** Where it leaves the agent and where it comes to the outcome. */
	from: number;
	to: number;
	height: number;
};
export type Flow = {agents: Node[]; outcomes: Node<IssueOutcome>[]; links: Link[]; height: number};

/** How high all the issues together are, in pixels. */
const FLOW = 200;
/** One issue of hundreds still has to be seen. */
const THINNEST = 3;
const GAP = 12;
/** Names stand next to the middles of their nodes and need a line each. */
const LINE = 26;

function stack<Id>(nodes: Node<Id>[]) {
	let bottom = 0;
	nodes.forEach((node, i) => {
		const above = nodes[i - 1];
		const line = above ? above.y + above.height / 2 + LINE : LINE / 2;
		node.y = Math.max(above ? above.y + above.height + GAP : 0, line - node.height / 2);
		bottom = Math.max(node.y + node.height, node.y + node.height / 2 + LINE / 2);
	});
	return bottom;
}

export function issueFlow(issues: WorkedIssue[]): Flow {
	const groups = new Map<string, {id: string; name: string; counts: Map<IssueOutcome, number>}>();
	for (const {agentId, agent, outcome} of issues) {
		const group = groups.get(agentId) ?? {id: agentId, name: agent, counts: new Map()};
		groups.set(agentId, group);
		group.counts.set(outcome, (group.counts.get(outcome) ?? 0) + 1);
	}
	const node = <Id>(id: Id, name: string): Node<Id> => ({id, name, count: 0, y: 0, height: 0});
	const right = outcomes.map(({id, label}) => node(id, label));
	const links: Link[] = [];
	const left = [...groups.values()]
		.sort((a, b) => a.name.localeCompare(b.name, "en"))
		.map(({id, name, counts}) => {
			const agent = node(id, name);
			for (const outcome of right) {
				const count = counts.get(outcome.id);
				if (!count) continue;
				const height = Math.max((count / issues.length) * FLOW, THINNEST);
				links.push({agent, outcome, count, from: agent.height, to: outcome.height, height});
				for (const end of [agent, outcome]) {
					end.count += count;
					end.height += height;
				}
			}
			return agent;
		});
	const reached = right.filter(outcome => outcome.count);
	const bottoms = [stack(left), stack(reached)];
	const height = Math.max(...bottoms);
	[left, reached].forEach((column, i) => {
		for (const item of column) item.y += (height - bottoms[i]) / 2;
	});
	for (const link of links) {
		link.from += link.agent.y;
		link.to += link.outcome.y;
	}
	return {agents: left, outcomes: reached, links, height};
}

/** A band across a drawing 100 wide. */
export function band({from, to, height}: Link): string {
	return `M0 ${from}C50 ${from} 50 ${to} 100 ${to}V${to + height}C50 ${to + height} 50 ${from + height} 0 ${from + height}Z`;
}

export type Scored = WorkedIssue & {score: number};
export type Tick = {value: number; at: number};

/** Issues the chart can place: scored, with their tokens known. */
export const scored = (issues: WorkedIssue[]) =>
	issues.filter((issue): issue is Scored => issue.score !== null && issue.tokens > 0);

/** Places of tokens and scores in percent. Tokens differ by orders of magnitude, so their scale is logarithmic. */
export function priceScales(issues: Scored[]) {
	const tokens = issues.map(issue => issue.tokens);
	const [min, max] = [Math.min(...tokens), Math.max(...tokens)];
	const steps = max / min > 100 ? [1] : [1, 2, 5];
	const marks: number[] = [];
	for (let power = 0; power < 16; power++) for (const step of steps) marks.push(step * 10 ** power);
	const first = marks.findLastIndex(mark => mark <= min);
	const last = Math.max(marks.findIndex(mark => mark >= max), first + 1);
	const span = Math.log(marks[last] / marks[first]);
	const x = (value: number) => (Math.log(value / marks[first]) / span) * 100;

	const low = Math.min(Math.floor(Math.min(...issues.map(issue => issue.score)) / 2) * 2, 6);
	const y = (score: number) => ((score - low) / (10 - low)) * 100;
	const scores = [];
	for (let score = low; score <= 10; score += low === 6 ? 1 : 2) scores.push({value: score, at: y(score)});
	return {x, y, tokens: marks.slice(first, last + 1).map((value): Tick => ({value, at: x(value)})), scores};
}

/** What each agent's scored issues cost and get on average, by name. */
export function averages(issues: Scored[]) {
	const groups = Map.groupBy(issues, issue => issue.agentId);
	const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
	return [...groups]
		.map(([id, list]) => ({
			id,
			name: list[0].agent,
			count: list.length,
			score: mean(list.map(issue => issue.score)),
			tokens: mean(list.map(issue => issue.tokens)),
		}))
		.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

"use client";

import {ChevronDownIcon} from "lucide-react";
import {Fragment, useCallback} from "react";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@jourloy/00/ui/collapsible";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@jourloy/00/ui/table";
import {Tooltip, TooltipContent, TooltipTrigger} from "@jourloy/00/ui/tooltip";
import {Link} from "@/components/navigation";
import {api, type WorkedIssue} from "@/lib/api";
import {
	averages,
	band,
	issueFlow,
	outcomes,
	priceScales,
	scored,
	type Link as Flowing,
	type Scored,
} from "@/lib/issue-charts";
import {scoreText} from "@/lib/issues";
import {inside, t} from "@/lib/language";
import {formatDuration, formatTokens, periodStart, type Period} from "@/lib/runs";
import {UserAvatar} from "./icons";
import {Failed, useLoaded} from "./run-stats";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import runs from "./run-activity.module.css";
import styles from "./issue-charts.module.css";

const share = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;
const outcomeOf = (issue: WorkedIssue) => outcomes.find(({id}) => id === issue.outcome)?.one;

/** Where the issues of the period are now, and what the scores of their reviews cost. */
export function IssueCharts({period}: {period: Period}) {
	const {slug} = useWorkspace();
	const load = useCallback(
		() => api.workedIssues(slug, periodStart(period)).then(({issues}) => issues),
		[slug, period]
	);
	const {data, retry} = useLoaded(load);
	const state =
		data === null ? (
			<Skeleton className={styles.skeleton} />
		) : data === "failed" ? (
			<Failed retry={retry} />
		) : null;
	const issues = Array.isArray(data) ? data : [];

	return (
		<>
			<AtmosphereWindow title={t("Issue path")} bodyClassName={runs.body}>
				{state ??
					(issues.length ? (
						<Path issues={issues} />
					) : (
						<p className={app.muted}>{t("Agents did not work on regular issues in this period.")}</p>
					))}
			</AtmosphereWindow>
			<AtmosphereWindow title={t("Cost of quality")} bodyClassName={runs.body}>
				{state ??
					(scored(issues).length ? (
						<Price issues={scored(issues)} hidden={issues.length - scored(issues).length} />
					) : (
						<p className={app.muted}>
							{t("No issues with a score in this period. A score appears when the issue path has an evaluation step.")}
						</p>
					))}
			</AtmosphereWindow>
		</>
	);
}

function Path({issues}: {issues: WorkedIssue[]}) {
	const flow = issueFlow(issues);
	const number = (id: string) => flow.outcomes.find(outcome => outcome.id === id)?.count ?? 0;
	const closed = number("accepted") + number("returned");
	const about = ({agent, outcome, count: value}: Flowing) =>
		t("{name}, {name2}: {n} issue, {share} of the agent's issues|{name}, {name2}: {n} issues, {share} of the agent's issues", {n: value, name: agent.name, name2: inside(outcome.name), share: share(value, agent.count)});
	const order = outcomes.map(({id}) => id);

	return (
		<>
			<p className={app.muted}>
				{closed ? t("{n} issue, {closed} closed, {number} of them without a return ({share}). A return is when the evaluation sent an issue back for changes or someone moved it back after a successful run. Deleted issues are not counted.|{n} issues, {closed} closed, {number} of them without a return ({share}). A return is when the evaluation sent an issue back for changes or someone moved it back after a successful run. Deleted issues are not counted.", {n: issues.length, closed, number: number("accepted"), share: share(number("accepted"), closed)}) : t("{n} issue, {closed} closed. A return is when the evaluation sent an issue back for changes or someone moved it back after a successful run. Deleted issues are not counted.|{n} issues, {closed} closed. A return is when the evaluation sent an issue back for changes or someone moved it back after a successful run. Deleted issues are not counted.", {n: issues.length, closed})}
			</p>
			<div className={styles.scroller}>
				<div className={styles.flow} style={{height: flow.height}}>
					<div className={styles.names}>
						{flow.agents.map(agent => (
							<span key={agent.id} style={{top: agent.y + agent.height / 2}}>
								<UserAvatar user={{id: agent.id, name: agent.name, kind: "app"}} size="sm" />
								<span className={styles.agent} title={agent.name}>
									{agent.name}
								</span>
								<b>{agent.count}</b>
							</span>
						))}
					</div>
					<div className={styles.bands}>
						<Tooltip<Flowing>>
							{({payload}) => (
								<>
									<svg viewBox={`0 0 100 ${flow.height}`} preserveAspectRatio="none">
										{flow.links.map(link => (
											<TooltipTrigger
												key={`${link.agent.id} ${link.outcome.id}`}
												payload={link}
												delay={0}
												render={
													<path
														d={band(link)}
														role="img"
														tabIndex={0}
														aria-label={about(link)}
														className={styles.band}
														data-outcome={link.outcome.id}
													/>
												}
											/>
										))}
									</svg>
									<TooltipContent>{payload ? about(payload) : null}</TooltipContent>
								</>
							)}
						</Tooltip>
						{flow.agents.map(({id, y, height}) => (
							<i key={id} className={styles.node} style={{top: y, height}} />
						))}
						{flow.outcomes.map(({id, y, height}) => (
							<i key={id} className={styles.node} data-outcome={id} style={{top: y, height}} />
						))}
					</div>
					<div className={styles.names}>
						{flow.outcomes.map(outcome => (
							<span key={outcome.id} style={{top: outcome.y + outcome.height / 2}}>
								{outcome.name} <b>{outcome.count}</b>
							</span>
						))}
					</div>
				</div>
			</div>
			<IssueList
				issues={issues.toSorted((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome))}
				label={t("Issues by outcome")}
			/>
		</>
	);
}

/** Four shapes, filled and then hollow: agents differ without colour too (00.md §3.4). */
const shapes = [
	<circle key="circle" cx="6" cy="6" r="4.5" />,
	<rect key="square" x="2" y="2" width="8" height="8" />,
	<path key="triangle" d="M6 1 11 10.5H1Z" />,
	<path key="diamond" d="M6 .5 11.5 6 6 11.5.5 6Z" />,
];

function Shape({index}: {index: number}) {
	return (
		<svg
			viewBox="0 0 12 12"
			width="14"
			height="14"
			className={styles.shape}
			data-tone={index % shapes.length}
			data-hollow={index % (2 * shapes.length) < shapes.length ? undefined : ""}
			aria-hidden="true"
		>
			{shapes[index % shapes.length]}
		</svg>
	);
}

function Price({issues, hidden}: {issues: Scored[]; hidden: number}) {
	const {slug, members} = useWorkspace();
	const {x, y, tokens, scores} = priceScales(issues);
	const agents = averages(issues);
	// By all agents of the workspace, so that another period keeps the shapes.
	const known = [
		...new Set([...members.filter(({kind}) => kind === "app"), ...agents].map(({id}) => id)),
	];
	const about = (issue: Scored) =>
		t("{agent}, score {scoreText}, {tokens}\u00a0tokens", {agent: issue.agent, scoreText: scoreText(issue.score), tokens: formatTokens(issue.tokens)});

	return (
		<>
			<p className={app.muted}>
				{hidden ? t("Each dot is an issue: the score of its last evaluation and the tokens for all the work on it, rework included. The further left and up a dot is, the better the value. Without a score or token data: {n} issue.|Each dot is an issue: the score of its last evaluation and the tokens for all the work on it, rework included. The further left and up a dot is, the better the value. Without a score or token data: {n} issues.", {n: hidden}) : t("Each dot is an issue: the score of its last evaluation and the tokens for all the work on it, rework included. The further left and up a dot is, the better the value.")}
			</p>
			<ul className={styles.legend}>
				{agents.map(agent => (
					<li key={agent.id}>
						<Shape index={known.indexOf(agent.id)} />
						<span>
							<b>{agent.name}</b>{t(": average score {scoreText} and {tokens}\u00a0tokens, {n} issue|: average score {scoreText} and {tokens}\u00a0tokens, {n} issues", {n: agent.count, scoreText: scoreText(agent.score), tokens: formatTokens(agent.tokens)})}
						</span>
					</li>
				))}
			</ul>
			<div className={styles.scroller}>
				<div className={styles.price}>
					<div className={styles.plot}>
						<div aria-hidden="true">
							{scores.map(({value, at}) => (
								<Fragment key={value}>
									<i className={styles.row} style={{bottom: `${at}%`}} />
									<span className={styles.score} style={{bottom: `${at}%`}}>
										{value}
									</span>
								</Fragment>
							))}
							{tokens.map(({value, at}) => (
								<Fragment key={value}>
									<i className={styles.column} style={{left: `${at}%`}} />
									<span className={styles.tokens} style={{left: `${at}%`}}>
										{formatTokens(value)}
									</span>
								</Fragment>
							))}
						</div>
						<Tooltip<Scored>>
							{({payload}) => (
								<>
									{issues.map(issue => (
										<TooltipTrigger
											key={issue.identifier}
											payload={issue}
											delay={0}
											className={styles.point}
											style={{left: `${x(issue.tokens)}%`, bottom: `${y(issue.score)}%`}}
											render={
												<Link
													href={`/w/${slug}/issue/${issue.identifier}`}
													aria-label={`${issue.identifier} ${issue.title}. ${about(issue)}`}
												/>
											}
										>
											<Shape index={known.indexOf(issue.agentId)} />
										</TooltipTrigger>
									))}
									<TooltipContent>
										{payload ? (
											<>
												{payload.identifier} {payload.title}
												<br />
												{about(payload)}
											</>
										) : null}
									</TooltipContent>
								</>
							)}
						</Tooltip>
					</div>
				</div>
			</div>
			<p className={app.muted}>
				{t("The vertical axis is the score, the horizontal one is tokens per issue. The token scale is logarithmic, so that expensive issues do not squeeze the rest against the edge.")}
			</p>
			<IssueList issues={issues.toSorted((a, b) => b.score - a.score)} label={t("Issues by score")} />
		</>
	);
}

function IssueList({issues, label}: {issues: WorkedIssue[]; label: string}) {
	const {slug} = useWorkspace();
	return (
		<Collapsible>
			<CollapsibleTrigger className={runs.more}>
				<ChevronDownIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				{t("Issues as a table")}
			</CollapsibleTrigger>
			<CollapsibleContent>
				<Table aria-label={label} className={runs.list}>
					<TableHeader>
						<TableRow>
							<TableHead>{t("Issue")}</TableHead>
							<TableHead>{t("Agent")}</TableHead>
							<TableHead>{t("Outcome")}</TableHead>
							<TableHead numeric>{t("Score")}</TableHead>
							<TableHead numeric>{t("Tokens")}</TableHead>
							<TableHead numeric>{t("Time")}</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{issues.map(issue => (
							<TableRow key={issue.identifier}>
								<TableCell className={runs.issue}>
									<Link href={`/w/${slug}/issue/${issue.identifier}`}>
										{issue.identifier} {issue.title}
									</Link>
									{issue.project ? <span className={runs.project}>{issue.project}</span> : null}
								</TableCell>
								<TableCell>{issue.agent}</TableCell>
								<TableCell>{outcomeOf(issue)}</TableCell>
								<TableCell numeric>{issue.score === null ? "—" : scoreText(issue.score)}</TableCell>
								<TableCell numeric>{formatTokens(issue.tokens)}</TableCell>
								<TableCell numeric>{formatDuration(issue.ms)}</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</CollapsibleContent>
		</Collapsible>
	);
}

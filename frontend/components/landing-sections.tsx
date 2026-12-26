"use client";

import {useEffect, useLayoutEffect, useRef, useState, type CSSProperties} from "react";
import {CheckIcon, CopyIcon} from "lucide-react";
import {AtmosphereIcon, useAtmosphereMotion} from "@jourloy/00/components";
import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {t} from "@/lib/language";
import {releaseUrl, REPOSITORY, SERVER_GUIDE} from "@/lib/releases";
import {AgentMark} from "./agent-mark";
import {GitHubMark} from "./icons";
import {hop, mix, useEntrance} from "./landing-motion";
import {Soul, type Agent} from "./landing-soul";
import {Head, Title} from "./landing-title";
import {Typed} from "./landing-typed";
import {ProgramIcon} from "./program-icon";
import landing from "./landing.module.css";
import styles from "./landing-sections.module.css";

const agents: {mark: Agent; name: string}[] = [
	{mark: "claude", get name() { return t("Claude"); }},
	{mark: "codex", name: "Codex"},
	{mark: "antigravity", name: "Antigravity"},
];
const nameOf = (mark: Agent) => agents.find(agent => agent.mark === mark)!.name;

/** A row of buttons, one of which is chosen. `tabs` stand on the panel they change and grow into it. */
export function Choice({
	label,
	items,
	value,
	onChange,
	tabs,
	material = "ink",
	marks,
}: {
	label: string;
	items: readonly string[];
	value: number;
	onChange: (index: number) => void;
	/** The group of the panel under the tabs. */
	tabs?: string;
	material?: "ink" | "foil";
	marks?: readonly Agent[];
}) {
	return (
		<div role="group" aria-label={label} className={landing.pick} data-tabs={tabs && ""}>
			{items.map((name, index) => (
				<button
					key={name}
					type="button"
					{...atmosphereCastProps(index === value && material, {group: tabs, name: `choice ${label}`, radius: tabs ? 16 : 12})}
					aria-pressed={index === value}
					onClick={() => onChange(index)}
				>
					{marks ? <AgentMark mark={marks[index]} /> : null}
					{name}
				</button>
			))}
		</div>
	);
}

/* ---------- The team ---------- */

const topics: {id: string; title: string; parts: {mark: Agent; role: string; text: string}[]}[] = [
	{
		id: "MAP-40",
		get title() { return t("Maps that work offline"); },
		parts: [
			{mark: "claude", get role() { return t("Lead agent"); }, get text() { return t("Wrote down what has to work without a network and gave the issue to the developer."); }},
			{mark: "codex", get role() { return t("Developer"); }, get text() { return t("Saves each region in one file. The map opens in airplane mode, and the tests pass."); }},
			{mark: "antigravity", get role() { return t("Checker"); }, get text() { return t("9.3 out of 10 on average. One remark: show how much space a region takes."); }},
		],
	},
	{
		id: "GAME-33",
		get title() { return t("A lighthouse for the harbor level"); },
		parts: [
			{mark: "claude", get role() { return t("Lead agent"); }, get text() { return t("Described the size, the style and the animation, and gave the rest to the artist and the modeler."); }},
			{mark: "codex", get role() { return t("Artist"); }, get text() { return t("Drew the key art and a sheet with the front, the side and the top."); }},
			{mark: "antigravity", get role() { return t("3D modeler"); }, get text() { return t("Built it in Blender by the drawings and turned the lamp on."); }},
		],
	},
];

/** Three roles do their parts one after another, and the parts run together into one result. */
export function Team() {
	const root = useRef<HTMLDivElement>(null);
	const motion = useAtmosphereMotion();
	const [selected, setSelected] = useState(0);
	/** Whose turn it is to speak: a part, 3 for the result, 4 when everything is said. */
	const [turn, setTurn] = useState(4);
	const [round, setRound] = useState(0);
	const topic = topics[selected];
	useEntrance(root, () => setTurn(-1), () => setTurn(0), 0.2);
	const start = (index: number) => {
		setSelected(index);
		setRound(round + 1);
		setTurn(motion === "run" ? 0 : 4);
	};
	const next = () => window.setTimeout(() => setTurn(old => (old === turn ? old + 1 : old)), 420);
	const ready = motion === "run" ? turn : 4;
	const say = (index: number, text: string) =>
		index <= ready ? <Typed key={`${round} ${selected}`} text={text} play={index === ready} onDone={next} /> : text;

	return (
		<section className={landing.section} id="team" aria-labelledby="team-title">
			<Head
				id="team-title"
				title={t("Give the work to a team")}
				lead={t("One agent leads: it writes issues up and gives them to roles. Add a developer, an artist, a checker or a role of your own, and each does its part.")}
			/>
			<Choice label={t("Choose an issue")} items={topics.map(item => item.title)} value={selected} onChange={start} />
			<div ref={root}>
				<ol className={styles.team}>
					{topic.parts.map((part, index) => (
						<li
							key={index}
							{...atmosphereCastProps(index <= ready && (ready >= 3 ? "foil" : "paper"), {group: ready >= 3 ? "team" : `part ${index}`, radius: 12, from: [0.5, 1]})}
							data-silent={index > ready || undefined}
						>
							<Soul mark={part.mark} size={64} walk={index === ready} />
							<h3>{part.role}</h3>
							<p>{say(index, part.text)}</p>
						</li>
					))}
				</ol>
				<div {...atmosphereCastProps(ready >= 3 && "foil", {group: "team", radius: 16})} className={styles.result} data-silent={ready < 3 || undefined}>
					<AtmosphereIcon name="profile" size={96} />
					<div>
						<h3>{t("You")}</h3>
						<p>{say(3, t("The result comes to you. Accept it, or reply to send it back with remarks."))}</p>
					</div>
				</div>
			</div>
			<div className={landing.acts}>
				<button type="button" {...atmosphereCastProps("ink", {radius: 12})} onClick={() => start(selected)}>
					{t("Show again")}
				</button>
			</div>
		</section>
	);
}

/* ---------- The kinds of work ---------- */

type Step = {name: string; who: "you" | "agent"; note: string};
const kinds: {name: string; lead: string; steps: Step[]}[] = [
	{
		get name() { return t("Code"); },
		get lead() { return t("An agent follows the CLAUDE.md or AGENTS.md of your project and works in its folder."); },
		steps: [
			{get name() { return t("Groom"); }, who: "agent", get note() { return t("Fills in a backlog issue and moves it to Todo. If something is unclear, it asks in a comment."); }},
			{get name() { return t("Work"); }, who: "agent", get note() { return t("Changes the code, runs the tests and posts what it did."); }},
			{get name() { return t("Evaluate"); }, who: "agent", get note() { return t("Scores each criterion out of 10 in a session of its own. Every score has to be above 8 to pass."); }},
			{get name() { return t("Review"); }, who: "you", get note() { return t("Read the summary and the commits. Reply to send the issue back with remarks."); }},
		],
	},
	{
		get name() { return t("3D model"); },
		get lead() { return t("Describe an object. Agents draw its references, then build it in Blender on your computer."); },
		steps: [
			{get name() { return t("Describe"); }, who: "you", get note() { return t("Write what the object is and attach references of your own if you have them."); }},
			{get name() { return t("References"); }, who: "agent", get note() { return t("Codex or Antigravity draws key art, a model sheet, details and a card with sizes and materials."); }},
			{get name() { return t("Approve"); }, who: "you", get note() { return t("Accept the references or send them back with remarks."); }},
			{get name() { return t("Build"); }, who: "agent", get note() { return t("Builds the model in Blender and shows a turntable and the basic animations."); }},
			{get name() { return t("Accept"); }, who: "you", get note() { return t("Accept the model, and the same agent saves it in the repository of the project."); }},
		],
	},
	{
		get name() { return t("Video"); },
		get lead() { return t("From an idea to a file with texts for every platform. You can switch off the stages you don’t need."); },
		steps: [
			{get name() { return t("Idea"); }, who: "you", get note() { return t("Say what the video is about and add files to follow."); }},
			{get name() { return t("Brief"); }, who: "agent", get note() { return t("Writes the brief. You check it, or give that check to another agent."); }},
			{get name() { return t("Production"); }, who: "agent", get note() { return t("Shoots, edits and uploads the video."); }},
			{get name() { return t("Review"); }, who: "you", get note() { return t("Accept the video or leave remarks tied to a second."); }},
			{get name() { return t("Translate"); }, who: "agent", get note() { return t("Translates the voice, the captions and the screen, and writes titles and descriptions."); }},
			{get name() { return t("Publish"); }, who: "you", get note() { return t("Download the file, copy the texts and mark the post as out."); }},
		],
	},
	{
		get name() { return t("Research"); },
		get lead() { return t("Check an idea, a market or a decision before you build. A report takes three runs."); },
		steps: [
			{get name() { return t("Ask"); }, who: "you", get note() { return t("Describe the idea, the market or the change you are thinking about."); }},
			{get name() { return t("Explore"); }, who: "agent", get note() { return t("Looks for names, examples and sources on the web."); }},
			{get name() { return t("Compare"); }, who: "agent", get note() { return t("Compares demand and competitors, or the pros, costs and consequences of each option."); }},
			{get name() { return t("Conclude"); }, who: "agent", get note() { return t("Writes a report with sources, the limits of the data and the first step to take."); }},
			{get name() { return t("Decide"); }, who: "you", get note() { return t("Read the short version, or download the whole report as Markdown."); }},
		],
	},
];

const kindIcons = ["commands", "layers", "video-clip", "library"] as const;

/** An agent walks the path of a kind of work and stops where the reader decides. */
export function WorkKinds() {
	const route = useRef<HTMLDivElement>(null);
	const walker = useRef<HTMLDivElement>(null);
	const motion = useAtmosphereMotion();
	const [visible, setVisible] = useState(false);
	const [selected, setSelected] = useState(0);
	const [step, setStep] = useState(0);
	const [arrived, setArrived] = useState(0);
	const kind = kinds[selected];
	const stop = kind.steps[step];
	const last = step === kind.steps.length - 1;
	const spot = selected * 10 + step;
	const walks = motion === "run" && arrived !== spot;

	useEffect(() => {
		const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {threshold: 0.4});
		observer.observe(route.current!);
		return () => observer.disconnect();
	}, []);
	useLayoutEffect(() => {
		const place = () => {
			const station = route.current!.querySelectorAll("button")[step];
			const from = route.current!.getBoundingClientRect();
			const box = station.getBoundingClientRect();
			walker.current!.style.transform = `translate(${box.right - from.left - 84}px, ${box.top - from.top - 60}px)`;
		};
		place();
		const observer = new ResizeObserver(place);
		observer.observe(route.current!);
		return () => observer.disconnect();
	}, [selected, step]);
	useEffect(() => {
		const timer = window.setTimeout(() => setArrived(spot), 600);
		return () => window.clearTimeout(timer);
	}, [spot]);
	useEffect(() => {
		if (!visible || motion !== "run" || stop.who === "you" || last) return;
		const timer = window.setTimeout(() => setStep(step + 1), 2600);
		return () => window.clearTimeout(timer);
	}, [visible, motion, stop, step, last]);

	return (
		<section className={landing.section} id="work" aria-labelledby="work-title">
			<Head
				id="work-title"
				title={t("More than code")}
				lead={t("Every kind of work has its own path. Agents do the long stretches, and you decide at the stops.")}
			/>
			<Choice
				label={t("Kind of work")}
				items={kinds.map(item => item.name)}
				value={selected}
				tabs="kinds"
				material="foil"
				onChange={index => {
					setSelected(index);
					setStep(0);
				}}
			/>
			<div {...atmosphereCastProps("foil", {group: "kinds", radius: 16})} className={styles.panel}>
				<div className={styles.kind}>
					<AtmosphereIcon key={selected} name={kindIcons[selected]} size={96} />
					<p className={landing.lead}>{kind.lead}</p>
				</div>
				<div ref={route} className={styles.route}>
					<ol className={styles.path} key={selected}>
						{kind.steps.map((item, index) => (
							<li key={item.name}>
								<button
									type="button"
									{...atmosphereCastProps(index > step ? "foil" : item.who === "you" ? "ink" : "hole", {
										group: "path",
										join: "straight",
										plain: true,
										radius: 12,
										from: [0, 0.5],
									})}
									aria-pressed={index === step}
									onClick={() => setStep(index)}
								>
									<small>{item.who === "you" ? t("You") : t("Agent")}</small>
									<strong>{item.name}</strong>
								</button>
							</li>
						))}
					</ol>
					<div ref={walker} className={styles.walker} data-walk={walks || undefined} aria-hidden="true">
						<Soul mark={agents[(selected + step) % 3].mark} size={64} />
					</div>
				</div>
				<div className={styles.turn}>
					<p aria-live="polite">
						<strong>{stop.name}.</strong> {stop.note}
					</p>
					<button
						key={spot}
						type="button"
						{...atmosphereCastProps("ink", {radius: 12})}
						data-calls={stop.who === "you" || undefined}
						onClick={() => setStep(last ? 0 : step + 1)}
					>
						{last ? t("Start over") : stop.who === "you" ? t("{name} and go on", {name: stop.name}) : t("Next step")}
					</button>
				</div>
			</div>
		</section>
	);
}

/* ---------- What an agent costs ---------- */

const contenders: {mark: Agent; effort: string}[] = [
	{mark: "claude", effort: "high"},
	{mark: "claude", effort: "medium"},
	{mark: "codex", effort: "high"},
	{mark: "codex", effort: "medium"},
	{mark: "antigravity", effort: "default"},
];
const metrics = [
	{key: "score", get name() { return t("Score"); }, get hint() { return t("Average score of the evaluator, out of 10."); }, max: 10, format: (n: number) => n.toFixed(1)},
	{key: "tokens", get name() { return t("Tokens"); }, get hint() { return t("Tokens per issue, with every run that redid the work."); }, max: 1000, format: (n: number) => `${n}k`},
	{key: "time", get name() { return t("Time"); }, get hint() { return t("Agent time per issue, with every run that redid the work."); }, max: 60, format: (n: number) => t("{n} min", {n})},
] as const;
const labels: {name: string; values: Record<(typeof metrics)[number]["key"], number[]>}[] = [
	{get name() { return t("Bugs"); }, values: {score: [9.1, 8.9, 9.2, 8.7, 8.4], tokens: [420, 210, 380, 170, 240], time: [24, 13, 27, 12, 15]}},
	{get name() { return t("Features"); }, values: {score: [9.3, 8.5, 8.9, 8.1, 8.2], tokens: [880, 610, 790, 540, 560], time: [51, 36, 55, 33, 34]}},
];

/** A number that counts up or down to its new value. */
function Count({value, digits, format}: {value: number; digits: number; format: (value: number) => string}) {
	const motion = useAtmosphereMotion();
	const [state, setState] = useState({from: value, to: value, shown: value});
	if (state.to !== value) setState({from: state.shown, to: value, shown: state.shown});
	const {from, to} = state;
	useEffect(() => {
		if (from === to) return;
		let share = 0;
		const timer = window.setInterval(() => {
			share = motion === "run" ? Math.min(1, share + 0.06) : 1;
			setState({from, to, shown: share < 1 ? Number(mix(from, to, share).toFixed(digits)) : to});
			if (share === 1) window.clearInterval(timer);
		}, 30);
		return () => window.clearInterval(timer);
	}, [from, to, digits, motion]);
	return format(state.shown);
}

/** One measure at a time: the columns rise from one base, and the best one breaks away from it. */
export function Compare() {
	const root = useRef<HTMLUListElement>(null);
	const motion = useAtmosphereMotion();
	const [metric, setMetric] = useState(0);
	const [label, setLabel] = useState(0);
	const [flat, setFlat] = useState(false);
	const {key, name, hint, max, format} = metrics[metric];
	const values = labels[label].values[key];
	const best = values.indexOf(key === "score" ? Math.max(...values) : Math.min(...values));
	useEntrance(root, () => setFlat(true), () => setFlat(false), 0.35);
	const low = flat && motion === "run";
	useEffect(() => {
		if (!low && motion === "run") hop(root.current!.children[best].querySelector("svg"));
	}, [low, motion, best, metric, label]);
	return (
		<section className={landing.section} id="compare" aria-labelledby="compare-title">
			<Head
				id="compare-title"
				title={t("Who earns the job?")}
				lead={t("Domovoi keeps the score, tokens and time of every run. Compare agents, models and reasoning levels on your own projects and labels.")}
			/>
			<div className={styles.choices}>
				<Choice label={t("Measure")} items={metrics.map(item => item.name)} value={metric} onChange={setMetric} />
				<Choice label={t("Label")} items={labels.map(item => item.name)} value={label} onChange={setLabel} />
			</div>
			<ul ref={root} className={styles.race} aria-label={t("{name}, sample data", {name})}>
				{contenders.map(({mark, effort}, index) => {
					const wins = index === best && !low;
					return (
						<li
							key={mark + effort}
							{...atmosphereCastProps(wins ? "ink" : "foil", {group: wins ? "best" : "race", radius: 12, from: wins ? [0.5, 0] : [0.5, 1]})}
							style={{height: low ? "12%" : `${26 + (values[index] / max) * 74}%`}}
						>
							<Soul mark={mark} size={64} />
							<strong>
								<Count value={low ? 0 : values[index]} digits={key === "score" ? 1 : 0} format={format} />
							</strong>
							<span>
								{nameOf(mark)} {effort}
							</span>
						</li>
					);
				})}
			</ul>
			<div {...atmosphereCastProps("foil", {group: "race", radius: 16})} className={styles.base} aria-hidden="true">
				{contenders.map(({mark, effort}) => (
					<span key={mark + effort}>
						{nameOf(mark)} {effort}
					</span>
				))}
			</div>
			<p className={styles.note} aria-live="polite">
				{t("{hint} Sample data.", {hint})}
			</p>
		</section>
	);
}

/* ---------- Your own sessions ---------- */

const PORT = "http://127.0.0.1:13036";
const commands: Record<Agent, string> = {
	get claude() { return `claude mcp add --scope user --transport http domovoi ${PORT}/claude`; },
	get codex() { return `codex mcp add domovoi --url ${PORT}/codex`; },
	get antigravity() { return `agy mcp add domovoi ${PORT}/antigravity`; },
};

function Command({text, play}: {text: string; play?: boolean}) {
	const [copied, setCopied] = useState("");
	return (
		<>
			<code>
				<span aria-hidden="true">$ </span>
				<Typed key={text} text={text} play={play} />
			</code>
			<button
				type="button"
				aria-label={t("Copy the command")}
				onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(text))}
			>
				{copied === text ? <CheckIcon size={16} aria-hidden="true" /> : <CopyIcon size={16} aria-hidden="true" />}
				<span aria-live="polite">{copied === text ? t("Copied") : t("Copy")}</span>
			</button>
		</>
	);
}

/** An agent takes an issue in a terminal: the lines come one after another. */
function Session({mark, play}: {mark: Agent; play: boolean}) {
	const [line, setLine] = useState(play ? 0 : 3);
	const lines = [t("Take DOM-12 from Domovoi"), t("Reading DOM-12 and its comments"), t("Moved DOM-12 to In Progress as {nameOf}", {nameOf: nameOf(mark)})];
	return (
		<div className={styles.session}>
			{lines.map((text, index) => (
				<p key={text} data-silent={index > line || undefined}>
					{index ? <Soul mark={mark} size={24} /> : <span aria-hidden="true">&gt;</span>}
					<span>{index <= line ? <Typed key="typed" text={text} play={play} onDone={() => window.setTimeout(() => setLine(index + 1), 350)} /> : text}</span>
				</p>
			))}
		</div>
	);
}

export function Connect() {
	const root = useRef<HTMLDivElement>(null);
	const motion = useAtmosphereMotion();
	const [selected, setSelected] = useState(0);
	const [round, setRound] = useState(0);
	const {mark} = agents[selected];
	useEntrance(root, () => {}, () => setRound(1), 0.5);
	const play = round > 0 && motion === "run";
	return (
		<section className={`${landing.section} ${landing.duo}`} id="mcp" aria-labelledby="mcp-title">
			<div>
				<Title id="mcp-title">{t("In your own terminal")}</Title>
				<p className={landing.lead}>
					{t("The desktop app runs an MCP server for the sessions you start yourself. Run one command, and they can take issues, comment and change statuses.")}
				</p>
			</div>
			<div ref={root}>
				<Choice
					label={t("Agent")}
					items={agents.map(agent => agent.name)}
					marks={agents.map(agent => agent.mark)}
					value={selected}
					tabs="terminal"
					onChange={index => {
						setSelected(index);
						setRound(round + 1);
					}}
				/>
				<div {...atmosphereCastProps("ink", {group: "terminal", radius: 8})} className={styles.terminal}>
					<Command key={`command ${round}`} text={commands[mark]} play={play} />
					<Session key={round} mark={mark} play={play} />
				</div>
			</div>
		</section>
	);
}

/* ---------- A server of one's own ---------- */

export function OwnServer() {
	const root = useRef<HTMLDivElement>(null);
	const [seen, setSeen] = useState(false);
	useEntrance(root, () => {}, () => setSeen(true), 0.5);
	return (
		<section className={`${landing.section} ${landing.duo} ${landing.flip}`} id="own-server" aria-labelledby="own-server-title">
			<div>
				<Title id="own-server-title">{t("Or host it yourself")}</Title>
				<p className={landing.lead}>
					{t("Domovoi is open source under the MIT License. Run the whole tracker on your own server for free, with no plans and no limits on issues. The database and the files stay with you.")}
				</p>
				<div className={landing.acts}>
					<a {...atmosphereCastProps("foil", {radius: 12})} href={SERVER_GUIDE} target="_blank" rel="noopener">
						{t("Read the server guide")}
					</a>
					<a {...atmosphereCastProps("paper", {radius: 12})} href={REPOSITORY} target="_blank" rel="noopener">
						<GitHubMark /> {t("View on GitHub")}
					</a>
				</div>
			</div>
			<div ref={root} {...atmosphereCastProps("ink", {radius: 8})} className={styles.terminal}>
				<Command key={String(seen)} text={`curl -fsSL ${releaseUrl(undefined)}/install.sh | bash`} play={seen} />
				<p>{t("You need an x86-64 Linux server with Docker and a domain.")}</p>
			</div>
		</section>
	);
}

/* ---------- The slots for heavy programs ---------- */

/** `limit` is in minutes, as in the app. */
type Program = {name: string; icon: "model" | "game"; issue: string; title: string; mark: Agent; limit: number; all?: boolean};
const programs: Program[] = [
	{name: "Blender", icon: "model", get issue() { return t("GAME-42"); }, get title() { return t("Render the harbour"); }, mark: "claude", limit: 45},
	{name: "Unity", icon: "game", get issue() { return t("GAME-51"); }, get title() { return t("Run the play-mode tests"); }, mark: "codex", limit: 20},
	{get name() { return t("Godot export"); }, icon: "game", get issue() { return t("JAM-7"); }, get title() { return t("Export the final build"); }, mark: "antigravity", limit: 30, all: true},
];
type Entry = Program & {key: number; place: number | null; done: number};
type Line = {slots: number; next: number; finished: number; entries: Entry[]};
const CELLS = 24;

/** First come, first served, as in the app: a program that needs all the slots holds the line until they are free. */
function seat(entries: Entry[], slots: number): Entry[] {
	const result = entries.map(entry => ({...entry}));
	for (const entry of result) {
		if (entry.place !== null) continue;
		const busy = result.filter(other => other.place !== null);
		const used = busy.reduce((sum, other) => sum + (other.all ? slots : 1), 0);
		if (used + (entry.all ? slots : 1) > Math.max(slots, 1)) break;
		entry.place = [0, 1, 2].find(place => !busy.some(other => other.place === place))!;
	}
	return result;
}

export function HeavySlots() {
	const root = useRef<HTMLDivElement>(null);
	const motion = useAtmosphereMotion();
	const [visible, setVisible] = useState(false);
	const [line, setLine] = useState<Line>({
		slots: 2,
		next: 3,
		finished: 0,
		entries: [
			{...programs[0], key: 0, place: 0, done: 11},
			{...programs[1], key: 1, place: 1, done: 4},
			{...programs[0], issue: t("MAP-31"), title: t("Bake the terrain"), key: 2, place: null, done: 0},
		],
	});
	useEffect(() => {
		const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
		observer.observe(root.current!);
		return () => observer.disconnect();
	}, []);
	const busy = line.entries.length > 0;
	useEffect(() => {
		if (!visible || !busy || motion === "paused") return;
		const timer = window.setInterval(() => {
			setLine(old => {
				const moved = old.entries.map(entry => (entry.place === null ? entry : {...entry, done: entry.done + 1}));
				const left = moved.filter(entry => entry.done <= CELLS);
				return {...old, finished: old.finished + moved.length - left.length, entries: seat(left, old.slots)};
			});
		}, 420);
		return () => window.clearInterval(timer);
	}, [visible, busy, motion]);

	const taken = line.entries.filter(entry => entry.place !== null);
	const waiting = line.entries.filter(entry => entry.place === null);
	const all = taken.find(entry => entry.all);
	const count = Math.max(line.slots, ...taken.map(entry => entry.place! + 1));
	const free = count - (all ? count : taken.length);
	const status = !free ? (count > 1 ? t("all busy") : t("busy")) : taken.length ? t("{free} of {count} free", {free, count}) : count > 1 ? t("all free") : t("free");
	const add = (program: Program) =>
		setLine(old => ({
			...old,
			next: old.next + 1,
			entries: seat([...old.entries, {...program, key: old.next, place: null, done: 0}], old.slots),
		}));
	const resize = (slots: number) => setLine(old => ({...old, slots, entries: seat(old.entries, slots)}));

	return (
		<section className={`${landing.section} ${landing.duo}`} id="slots" aria-labelledby="slots-title">
			<div>
				<Title id="slots-title">{t("Easy on your computer")}</Title>
				<p className={landing.lead}>
					{t("Blender, game engines and builds take turns in heavy slots. Light issues don’t wait for them. Start a few programs and see who gets a slot.")}
				</p>
				<div role="group" aria-label={t("Start a program")} className={landing.acts}>
					{programs.map(program => (
						<button key={program.name} type="button" {...atmosphereCastProps("ink", {radius: 12})} disabled={line.entries.length > 6} onClick={() => add(program)}>
							+ {program.name}
						</button>
					))}
				</div>
				<p>{t("The export needs every slot at once, so it waits until all of them are free.")}</p>
			</div>
			<div ref={root}>
				<AtmosphereWindow title={t("heavy slots")} titleAside={status} {...atmosphereCastProps("paper", {radius: 8})}>
					<ol className={styles.slots} data-count={count} data-all={all && ""} style={{"--count": count} as CSSProperties}>
						{(all ? [all] : Array.from({length: count}, (_, place) => taken.find(entry => entry.place === place))).map((entry, place) => {
							const minutes = entry ? Math.floor((entry.done / CELLS) * entry.limit) : 0;
							return (
								<li key={place} {...atmosphereCastProps(entry && "foil", {name: `job ${entry?.key}`, plain: true, radius: 12})} data-free={!entry || undefined}>
									<span className={styles.number}>{entry?.all && count > 1 ? t("all slots") : t("slot {place}", {place: place + 1})}</span>
									<div className={styles.tools}>
										<ProgramIcon kind={entry?.icon ?? "free"} />
										{entry ? <Soul mark={entry.mark} /> : null}
									</div>
									<strong>{entry?.name ?? t("Free")}</strong>
									{entry ? (
										<>
											<p>
												<code>{entry.issue}</code> {entry.title}
											</p>
											<p className={styles.who}>
												{nameOf(entry.mark)} · {minutes ? t("{minutes} of {limit} min", {minutes, limit: entry.limit}) : t("just started")}
											</p>
											<span className={styles.limit} style={{"--done": `${(entry.done / CELLS) * 100}%`} as CSSProperties} aria-hidden="true" />
										</>
									) : null}
								</li>
							);
						})}
					</ol>
					<div className={styles.waiting}>
						<span className={styles.number}>{waiting.length ? t("Waiting in line") : t("Nobody is waiting, {finished} finished", {finished: line.finished})}</span>
						<ol>
							{waiting.map(entry => (
								<li key={entry.key} {...atmosphereCastProps("foil", {name: `job ${entry.key}`, plain: true, radius: 12})}>
									<AgentMark mark={entry.mark} /> {entry.name}
									{entry.all && line.slots > 1 ? t(", needs all slots") : ""}
								</li>
							))}
						</ol>
					</div>
				</AtmosphereWindow>
				<Choice
					label={t("Number of slots")}
					items={[1, 2, 3].map(slots => `${slots} ${slots === 1 ? t("slot") : t("slots")}`)}
					value={line.slots - 1}
					onChange={index => resize(index + 1)}
				/>
			</div>
		</section>
	);
}

import {Fragment} from "react";
import type {Metadata} from "next";
import Link from "next/link";
import {ArrowDownIcon, PlusIcon} from "lucide-react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {AtmosphereMarquee} from "@jourloy/00/components/AtmosphereMarquee";
import {
	AtmosphereMerge,
	atmosphereDropGroupProps,
	atmosphereDropProps,
	atmosphereSkyProps,
} from "@jourloy/00/components/AtmosphereMerge";
import {AgentMark} from "@/components/agent-mark";
import {Download} from "@/components/download";
import {GameScene} from "@/components/game-scene";
import {GitHubMark, ProductMark} from "@/components/icons";
import {ClosingSteps, Crossing, DesktopPreview, MotionToggle} from "@/components/landing-controls";
import {LandingFooter} from "@/components/landing-footer";
import {AssignStage} from "@/components/landing-hero";
import {NightShift} from "@/components/landing-night";
import {Compare, Connect, Council, HeavySlots, OwnServer, WorkKinds} from "@/components/landing-sections";
import styles from "@/components/landing.module.css";
import sections from "@/components/landing-sections.module.css";
import {PRODUCT_NAME} from "@/lib/format";
import {getRelease, REPOSITORY} from "@/lib/releases";

export const revalidate = 300;

export const metadata: Metadata = {
	title: {absolute: `${PRODUCT_NAME} — Issue tracker for people and coding agents`},
	description:
		"Track issues with your team and run Claude Code, Codex and Antigravity in your local project folders. Review their work in the same issue thread.",
	alternates: {canonical: "/"},
};

const agents = ["claude", "codex", "antigravity"] as const;
const palette = ["sheet", "pink", "green", "yellow", "lilac", "blue"] as const;

const steps = [
	{
		title: "Connect your project",
		description:
			"Create a workspace in the tracker. Sign in to the desktop app as the workspace owner, then point your project at its local folder.",
	},
	{
		title: "Move an issue to an agent",
		description:
			"Enable an agent and it gets its own status. Move an issue to Codex, for example, and Codex picks it up on the next check.",
	},
	{
		title: "Review the changes",
		description:
			"The agent works in your project folder, runs tests and posts a summary. Reply to the summary or mention the agent to continue.",
	},
];

const abilities = [
	"Grooms the backlog",
	"Writes code",
	"Runs tests",
	"Builds 3D models",
	"Makes videos",
	"Holds councils",
	"Scores results",
	"Checks ideas",
	"Answers comments",
];

const features = [
	{
		icon: "clock",
		title: "Repeating issues",
		text: "Update dependencies every Monday, or read new reviews every three days. The issue comes back by itself.",
	},
	{
		icon: "project",
		title: "Projects from scratch",
		text: "Describe an app, a site or a game and choose its scope. Agents plan it, build it and evaluate the result.",
	},
	{
		icon: "incidents",
		title: "Bug reports",
		text: "Give your game or site a link for bug reports. Each report arrives as an issue, with screenshots.",
	},
	{
		icon: "analytics",
		title: "Game statistics",
		text: "Daily players, reviews and visits from Steam and Roblox. Add your key to see sales and wishlists.",
	},
	{
		icon: "devices",
		title: "Several computers",
		text: "Give the game to the Windows PC and the site to the MacBook. Each takes only its own projects.",
	},
	{
		icon: "email",
		title: "Contacts",
		text: "Keep track of who you wrote to about a project. Agents prepare drafts, and you send them yourself.",
	},
	{
		icon: "layers",
		title: "Files in issues",
		text: "Screenshots, recordings and builds up to 500 MB. Pictures and videos open right in the thread.",
	},
	{
		icon: "archive",
		title: "Archive",
		text: "Finished work leaves the lists by itself. You can bring it back until it is deleted for good.",
	},
] as const;

const places = [
	{
		title: "On your computer",
		facts: [
			"Project folders. Agents work in them directly, and Domovoi doesn’t upload them.",
			"Agent keys for the tracker, encrypted with the system keystore. Agents never see them.",
			"Full run logs, and the agents themselves with their own sign-ins.",
		],
	},
	{
		title: "On the site",
		facts: [
			"Issues, comments and the files attached to them, open to members of the workspace.",
			"What each run left: its result, tokens, time and commits.",
			"The last log lines of a run in progress. Owners see them live, and the site doesn’t store them.",
		],
	},
];

const questions = [
	{
		title: "Can I use the tracker without the desktop app?",
		answer: "Yes. You can create projects, invite teammates, assign issues and discuss them in the browser. Install the desktop app when you want to run local agents.",
	},
	{
		title: "Do I need to install the agents separately?",
		answer: "Yes. Install and sign in to the command-line tools you want to use. Domovoi looks for them on your computer. You can also set the path to each one in Agents.",
	},
	{
		title: "Can an agent help plan the backlog?",
		answer: "Choose an agent for backlog grooming. It adds missing details to issues and moves them to Todo. If it needs more information, it asks in a comment.",
	},
	{
		title: "Can several agents discuss one issue?",
		answer: "Yes. Set up a council in the desktop app and move an issue to its status. Each agent comments in turn, then one summarizes the discussion. To ask just one agent, mention it in a comment, for example @codex.",
	},
	{
		title: "How do I know when an agent needs me?",
		answer: "The issue moves to a highlighted group at the top of your list, and its status stays the same. Domovoi also puts an issue there after two failed attempts in a row. Reply or edit the issue to let the agent try again.",
	},
	{
		title: "Can I limit what an agent is allowed to do?",
		answer: "Yes. Each agent has a permission mode, from file edits only to no checks at all. You also choose its projects, the number of issues it works on at once and a daily limit on runs.",
	},
	{
		title: "What happens when a subscription limit runs out?",
		answer: "Domovoi stops that agent until the limit resets, then continues in the same session. You can choose another agent to take its issues in the meantime.",
	},
	{
		title: "What languages does Domovoi speak?",
		answer: "The desktop app is in English and the tracker is in Russian. Agents comment in the language the issue is written in.",
	},
];

export default async function LandingPage() {
	const release = await getRelease();
	// Route fragments through Next so Back restores this page after opening /login from a section.
	const links = [
		{href: "/#demo", label: "Demo"},
		{href: "/#night", label: "Night shift"},
		{href: "/#work", label: "Features"},
		{href: "/#desktop", label: "Desktop app"},
		...(release ? [{href: "/#download", label: "Download"}] : []),
		{href: "/#faq", label: "FAQ"},
	];
	return (
		<AtmosphereMerge className={styles.landing} id="top">
			<header {...atmosphereSkyProps("day")} className={styles.bar}>
				<Link className={styles.brand} href="/#top">
					<ProductMark />
					{PRODUCT_NAME}
				</Link>
				<nav aria-label="Page sections">
					{links.map(({href, label}) => (
						<Link href={href} key={href}>
							{label}
						</Link>
					))}
				</nav>
				<div {...atmosphereDropGroupProps(26)} className={styles.barActions}>
					<MotionToggle />
					<a {...atmosphereDropProps()} className={styles.github} href={REPOSITORY} target="_blank" rel="noopener">
						<GitHubMark /> <span>GitHub</span>
					</a>
					<Link {...atmosphereDropProps("yellow")} href="/login">
						Sign in
					</Link>
				</div>
			</header>
			<main>
				<section {...atmosphereSkyProps("day", 0.45)} className={styles.hero} id="demo" aria-labelledby="landing-title">
					<h1 id="landing-title">One backlog for people and agents</h1>
					<div className={styles.intro}>
						<p className={styles.lead}>
							Assign an issue to Claude Code, Codex or Antigravity. They work in your local project folder and reply in
							the same thread.
						</p>
						<Link href="/#workflow">
							How it works <ArrowDownIcon size={20} aria-hidden="true" />
						</Link>
					</div>
					<AssignStage />
				</section>
				<div {...atmosphereDropGroupProps(34)}>
					<AtmosphereMarquee className={sections.strip} aria-label="What agents do" gap={4} fade={false}>
						{abilities.map((ability, index) => (
							<span key={ability} {...atmosphereDropProps(palette[index % palette.length], "rigid")}>
								<AgentMark mark={agents[index % 3]} /> {ability}
							</span>
						))}
					</AtmosphereMarquee>
				</div>
				<section {...atmosphereSkyProps("noon")} className={styles.section} id="workflow" aria-labelledby="workflow-title">
					<div className={styles.head}>
						<h2 className={styles.title} id="workflow-title">
							From issue to review
						</h2>
						<GameScene />
					</div>
					<ClosingSteps>
						{steps.map(({title, description}, index) => (
							<li key={title} {...atmosphereDropProps((["sheet", "yellow", "green"] as const)[index])}>
								<h3>
									{index + 1}. {title}
								</h3>
								<p>{description}</p>
							</li>
						))}
					</ClosingSteps>
				</section>
				<div {...atmosphereSkyProps("dusk")} className={styles.passage} />
				<NightShift />
				<Council />
				<div {...atmosphereSkyProps("dawn", 0.9)} className={styles.passage} />
				<WorkKinds />
				<Compare />
				<section {...atmosphereSkyProps("mint")} className={styles.section} id="desktop" aria-labelledby="desktop-title">
					<div className={styles.head}>
						<h2 className={styles.title} id="desktop-title">
							On your machine
						</h2>
						<p className={styles.lead}>
							Domovoi stays in your system tray. Set a daily run limit and choose how many issues agents can work on at
							once.
						</p>
					</div>
					<DesktopPreview />
				</section>
				<HeavySlots />
				<Connect />
				<section {...atmosphereSkyProps("ground")} className={styles.section} id="more" aria-labelledby="more-title">
					<div className={styles.head}>
						<h2 className={styles.title} id="more-title">
							Also in the house
						</h2>
						<p className={styles.lead}>The small things that keep a backlog in order.</p>
					</div>
					<ul {...atmosphereDropGroupProps(56)} className={sections.cells}>
						{features.map(({icon, title, text}, index) => (
							<li
								key={title}
								{...atmosphereDropProps((["sheet", "pink", "sheet", "green", "yellow", "sheet", "lilac", "sheet"] as const)[index])}
							>
								<AtmosphereIcon name={icon} size={48} />
								<h3>{title}</h3>
								<p>{text}</p>
							</li>
						))}
					</ul>
				</section>
				<section {...atmosphereSkyProps("mint")} className={styles.section} id="data" aria-labelledby="data-title">
					<div className={styles.head}>
						<h2 className={styles.title} id="data-title">
							What stays at home
						</h2>
						<p className={styles.lead}>
							Agents talk to Anthropic, OpenAI and Google under your own accounts. This is what Domovoi itself keeps, and
							where.
						</p>
					</div>
					<div {...atmosphereDropGroupProps(90)} className={sections.places}>
						{places.map(({title, facts}, index) => (
							<Fragment key={title}>
								{index ? <Crossing /> : null}
								<article {...atmosphereDropProps(index ? "blue" : "sheet")}>
									<h3>{title}</h3>
									<ul>
										{facts.map(fact => (
											<li key={fact}>{fact}</li>
										))}
									</ul>
								</article>
							</Fragment>
						))}
					</div>
				</section>
				{release ? <Download release={release} /> : null}
				<OwnServer />
				<section {...atmosphereSkyProps("ground")} className={`${styles.section} ${styles.duo} ${sections.faq}`} id="faq" aria-labelledby="faq-title">
					<h2 className={styles.title} id="faq-title">
						Questions
					</h2>
					<div {...atmosphereDropGroupProps(12)} className={sections.questions}>
						{questions.map(({title, answer}, index) => (
							<details key={title} {...atmosphereDropProps()} open={!index}>
								<summary>
									{title}
									<PlusIcon size={20} aria-hidden="true" />
								</summary>
								<p>{answer}</p>
							</details>
						))}
					</div>
				</section>
				<section {...atmosphereSkyProps("sunset", 0.4)} className={`${styles.section} ${sections.call}`} aria-labelledby="call-title">
					<h2 className={styles.title} id="call-title">
						Let someone keep the house
					</h2>
					<div {...atmosphereDropGroupProps(80)} className={sections.together}>
						{agents.map(mark => (
							<span key={mark} {...atmosphereDropProps()} aria-hidden="true">
								<AgentMark mark={mark} />
							</span>
						))}
						<Link {...atmosphereDropProps("yellow")} href="/login">
							Open the tracker
						</Link>
						{release ? (
							<Link {...atmosphereDropProps()} href="/#download">
								Download the app
							</Link>
						) : null}
					</div>
				</section>
			</main>
			<div {...atmosphereSkyProps("dusk")} className={styles.passage} />
			<LandingFooter release={release} />
		</AtmosphereMerge>
	);
}

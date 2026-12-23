import type {Metadata} from "next";
import Link from "next/link";
import {ArrowUpRightIcon, PlusIcon} from "lucide-react";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {AtmosphereMarquee} from "@jourloy/00/components/AtmosphereMarquee";
import {AtmospherePanel} from "@jourloy/00/components/AtmospherePanel";
import {AtmosphereReveal} from "@jourloy/00/components/AtmosphereReveal";
import {AtmosphereCircled, AtmosphereNote} from "@jourloy/00/components/AtmosphereShift";
import {AtmosphereWindow} from "@jourloy/00/components/AtmosphereWindow";
import {AgentMark} from "@/components/agent-mark";
import {Download} from "@/components/download";
import {GameScene} from "@/components/game-scene";
import {ProductMark} from "@/components/icons";
import {IssueDemo} from "@/components/issue-demo";
import {DesktopPreview, MotionToggle} from "@/components/landing-controls";
import {LandingFooter} from "@/components/landing-footer";
import {NightShift} from "@/components/landing-night";
import {Compare, Connect, Council, HeavySlots, WorkKinds} from "@/components/landing-sections";
import {ThemeMenu} from "@/components/theme-menu";
import styles from "@/components/landing.module.css";
import sections from "@/components/landing-sections.module.css";
import {PRODUCT_NAME} from "@/lib/format";
import {getRelease} from "@/lib/releases";

export const revalidate = 300;

export const metadata: Metadata = {
	title: {absolute: `${PRODUCT_NAME} — Issue tracker for people and coding agents`},
	description:
		"Track issues with your team and run Claude Code, Codex and Antigravity in your local project folders. Review their work in the same issue thread.",
	alternates: {canonical: "/"},
};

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
		<div className={styles.landing} id="top">
			<header className={styles.bar}>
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
				<div className={styles.navActions}>
					<ThemeMenu className={styles.pause} />
					<MotionToggle />
					<Link className={styles.chip} href="/login">
						Sign in <ArrowUpRightIcon size={18} aria-hidden="true" />
					</Link>
				</div>
			</header>
			<main>
				<IssueDemo
					between={
						<AtmosphereMarquee className={styles.marquee} aria-label="What agents do" gap={48} fade={false}>
							{abilities.map((ability, index) => (
								<span key={ability}>
									<AgentMark mark={(["claude", "codex", "antigravity"] as const)[index % 3]} /> {ability}
								</span>
							))}
						</AtmosphereMarquee>
					}
				/>
				<section className={styles.split} id="workflow" aria-labelledby="workflow-title">
					<div>
						<h2 id="workflow-title">
							From issue <br />
							to <AtmosphereCircled>review</AtmosphereCircled>
						</h2>
						<GameScene />
					</div>
					<ol className={styles.steps}>
						{steps.map(({title, description}, i) => (
							<li key={title}>
								<AtmosphereReveal
									as="span"
									duration={390}
									delay={120 * i}
									effect="spawn"
									aria-hidden="true"
								>
									<AtmosphereNote>{String(i + 1).padStart(2, "0")}</AtmosphereNote>
								</AtmosphereReveal>
								<div>
									<h3>{title}</h3>
									<p>{description}</p>
								</div>
							</li>
						))}
					</ol>
				</section>
				<NightShift />
				<Council />
				<WorkKinds />
				<Compare />
				<AtmospherePanel id="desktop" aria-labelledby="desktop-title" tone="ink" padding="none">
					<div className={styles.split}>
						<DesktopPreview />
					</div>
				</AtmospherePanel>
				<HeavySlots />
				<Connect />
				<section className={sections.section} id="more" aria-labelledby="more-title">
					<div className={styles.wrap}>
						<div className={sections.head}>
							<h2 id="more-title">Also in the house</h2>
							<p>The small things that keep a backlog in order.</p>
						</div>
						<ul className={sections.cellsGrid}>
							{features.map(({icon, title, text}) => (
								<li key={title}>
									<AtmosphereIcon name={icon} size={48} />
									<h3>{title}</h3>
									<p>{text}</p>
								</li>
							))}
						</ul>
					</div>
				</section>
				<AtmospherePanel band="pink" id="data" padding="none" aria-labelledby="data-title" className={sections.band}>
					<div className={`${styles.wrap} ${sections.section}`}>
						<div className={sections.head}>
							<h2 id="data-title">What stays at home</h2>
							<p>
								Agents talk to Anthropic, OpenAI and Google under your own accounts. This is what Domovoi itself keeps,
								and where.
							</p>
						</div>
						<div className={sections.places}>
							{places.map(({title, facts}) => (
								<AtmosphereWindow key={title} title={title}>
									<ul>
										{facts.map(fact => (
											<li key={fact}>{fact}</li>
										))}
									</ul>
								</AtmosphereWindow>
							))}
						</div>
					</div>
				</AtmospherePanel>
				{release ? <Download release={release} /> : null}
				<section className={styles.split} id="faq" aria-labelledby="faq-title">
					<h2 id="faq-title">
						Questions
						<AtmosphereNote className={styles.questionMark} aria-hidden="true">
							?
						</AtmosphereNote>
					</h2>
					<div>
						{questions.map(({title, answer}) => (
							<details key={title} className={styles.question}>
								<summary>
									{title}
									<PlusIcon size={20} aria-hidden="true" />
								</summary>
								<p>{answer}</p>
							</details>
						))}
					</div>
				</section>
				<section className={sections.call} aria-labelledby="call-title">
					<div className={styles.wrap}>
						<h2 id="call-title">
							Let someone keep <br />
							the house
						</h2>
						<div className={sections.callActions}>
							<Link className={styles.chip} href="/login">
								Open the tracker <ArrowUpRightIcon size={18} aria-hidden="true" />
							</Link>
							{release ? (
								<Link className={styles.chip} href="/#download">
									Download the app
								</Link>
							) : null}
						</div>
					</div>
				</section>
			</main>
			<LandingFooter release={release} />
		</div>
	);
}

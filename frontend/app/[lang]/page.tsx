import type {Metadata} from "next";
import {AtmosphereCast, atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";
import {AtmosphereGlyphField} from "@jourloy/00/components/AtmosphereGlyphField";
import {AtmosphereIcon} from "@jourloy/00/components/AtmosphereIcon";
import {Download} from "@/components/download";
import {GameScene} from "@/components/game-scene";
import {GitHubMark, ProductMark} from "@/components/icons";
import {Belts, Crossing, DesktopPreview, MotionToggle, Questions, SiteNav, Stairs, ThemeToggle, Trio} from "@/components/landing-controls";
import {LandingFooter} from "@/components/landing-footer";
import {AssignStage} from "@/components/landing-hero";
import {LandingLife} from "@/components/landing-life";
import {NightShift} from "@/components/landing-night";
import {Compare, Connect, HeavySlots, OwnServer, Team, WorkKinds} from "@/components/landing-sections";
import {Head, Title} from "@/components/landing-title";
import styles from "@/components/landing.module.css";
import sections from "@/components/landing-sections.module.css";
import {LanguageMenu} from "@/components/language-menu";
import {Link} from "@/components/navigation";
import {t} from "@/lib/language";
import {speakOnServer} from "@/lib/language/current.server";
import {languageCodes, type Language} from "@/lib/language/list";
import {getRelease, REPOSITORY} from "@/lib/releases";

export const revalidate = 300;

type Props = {params: Promise<{lang: string}>};

export async function generateMetadata({params}: Props): Promise<Metadata> {
	const lang = (await params).lang as Language;
	speakOnServer(lang);
	return {
		title: {absolute: t("Domovoi — Issue tracker for people and coding agents")},
		description: t("Track issues with your team and run Claude Code, Codex and Antigravity in your local project folders. Review their work in the same issue thread."),
		alternates: {
			canonical: `/${lang}`,
			languages: {...Object.fromEntries(languageCodes.map(code => [code, `/${code}`])), "x-default": "/"},
		},
	};
}

const steps = [
	{
		get title() { return t("Connect your project"); },
		get description() { return t("Create a workspace in the tracker. Sign in to the desktop app as the workspace owner, then point your project at its local folder."); },
	},
	{
		get title() { return t("Move an issue to an agent"); },
		get description() { return t("Each agent has a status of its own. Move an issue to “Codex”, for example, and Codex picks it up on the next check. Nobody takes issues from Todo."); },
	},
	{
		get title() { return t("Review the changes"); },
		get description() { return t("The agent works in your project folder, runs tests and posts a summary. Reply to the summary or mention the agent to continue."); },
	},
];

const abilities = () => [
	t("Grooms the backlog"),
	t("Writes code"),
	t("Runs tests"),
	t("Builds 3D models"),
	t("Makes videos"),
	t("Works as a team"),
	t("Scores results"),
	t("Checks ideas"),
	t("Answers comments"),
];

const features = [
	{
		icon: "clock",
		get title() { return t("Repeating issues"); },
		get text() { return t("Update dependencies every Monday, or read new reviews every three days. The issue comes back by itself."); },
	},
	{
		icon: "project",
		get title() { return t("Projects from scratch"); },
		get text() { return t("Describe an app, a site or a game and choose its scope. Agents plan it, build it and evaluate the result."); },
	},
	{
		icon: "incidents",
		get title() { return t("Bug reports"); },
		get text() { return t("Give your game or site a link for bug reports. Each report arrives as an issue, with screenshots."); },
	},
	{
		icon: "analytics",
		get title() { return t("Game statistics"); },
		get text() { return t("Daily players, reviews and visits from Steam and Roblox. Add your key to see sales and wishlists."); },
	},
	{
		icon: "devices",
		get title() { return t("Several computers"); },
		get text() { return t("Give the game to the Windows PC and the site to the MacBook. Each takes only its own projects."); },
	},
	{
		icon: "email",
		get title() { return t("Contacts"); },
		get text() { return t("Keep track of who you wrote to about a project. Agents prepare drafts, and you send them yourself."); },
	},
	{
		icon: "layers",
		get title() { return t("Files in issues"); },
		get text() { return t("Screenshots, recordings and builds up to 500 MB. Pictures and videos open right in the thread."); },
	},
	{
		icon: "archive",
		get title() { return t("Archive"); },
		get text() { return t("Finished work leaves the lists by itself. You can bring it back until it is deleted for good."); },
	},
] as const;

const places = [
	{
		icon: "home",
		get title() { return t("On your computer"); },
		get facts() { return [
			t("Project folders. Agents work in them directly, and Domovoi doesn’t upload them."),
			t("Agent keys for the tracker, encrypted with the system keystore. Agents never see them."),
			t("Full run logs, and the agents themselves with their own sign-ins."),
		]; },
	},
	{
		icon: "cloud",
		get title() { return t("On the site"); },
		get facts() { return [
			t("Issues, comments and the files attached to them, open to members of the workspace."),
			t("What each run left: its result, tokens, time and commits."),
			t("The last log lines of a run in progress. Owners see them live, and the site doesn’t store them."),
		]; },
	},
] as const;

const questions = [
	{
		get title() { return t("Can I use the tracker without the desktop app?"); },
		get answer() { return t("Yes. You can create projects, invite teammates, assign issues and discuss them in the browser. Install the desktop app when you want to run local agents."); },
	},
	{
		get title() { return t("Do I need to install the agents separately?"); },
		get answer() { return t("Yes. Install and sign in to the command-line tools you want to use. Domovoi looks for them on your computer. You can also set the path to each one in Agents."); },
	},
	{
		get title() { return t("Can an agent help plan the backlog?"); },
		get answer() { return t("Yes. The lead of your team adds missing details to the issues of the backlog and moves them to Todo, where they wait for you to choose an agent. If it needs more information, it asks in a comment."); },
	},
	{
		get title() { return t("Can several agents work on one issue?"); },
		get answer() { return t("Yes. The lead writes it up, a role does it, and the checker scores the result. A role can also ask another one for a part, such as references for a model. To ask one agent, mention it in a comment, for example @codex."); },
	},
	{
		get title() { return t("How do I know when an agent needs me?"); },
		get answer() { return t("The issue moves to a highlighted group at the top of your list, and its status stays the same. Domovoi also puts an issue there after two failed attempts in a row. Reply or edit the issue to let the agent try again."); },
	},
	{
		get title() { return t("Can I limit what an agent is allowed to do?"); },
		get answer() { return t("Yes. Each agent has a permission mode, from file edits only to no checks at all. You also choose its projects, the number of issues it works on at once and a daily limit on runs."); },
	},
	{
		get title() { return t("What happens when a subscription limit runs out?"); },
		get answer() { return t("Domovoi stops that agent until the limit resets, then continues in the same session. You can choose another agent to take its issues in the meantime."); },
	},
	{
		get title() { return t("What languages does Domovoi speak?"); },
		get answer() { return t("The site and the desktop app speak English, Russian, Spanish, Portuguese, Chinese, German and French. Agents comment in the language the issue is written in."); },
	},
];

export default async function LandingPage({params}: Props) {
	speakOnServer((await params).lang as Language);
	const release = await getRelease();
	// Route fragments through Next so Back restores this page after opening /login from a section.
	const links = [
		{href: "/#demo", label: t("Demo")},
		{href: "/#night", label: t("Night shift")},
		{href: "/#work", label: t("Features")},
		{href: "/#desktop", label: t("Desktop app")},
		...(release ? [{href: "/#download", label: t("Download")}] : []),
		{href: "/#faq", label: "FAQ"},
	];
	const place = ({icon, title, facts}: (typeof places)[number]) => (
		<article {...atmosphereCastProps("paper", {group: "places", radius: 16})}>
			<AtmosphereIcon name={icon} size={48} />
			<h3>{title}</h3>
			<ul>
				{facts.map(fact => (
					<li key={fact}>{fact}</li>
				))}
			</ul>
		</article>
	);
	return (
		<AtmosphereCast ripple className={styles.landing} id="top">
			<LandingLife />
			<header className={styles.bar}>
				<Link className={styles.brand} href="/#top">
					<ProductMark />
					Domovoi
				</Link>
				<SiteNav links={links} />
				<div className={styles.barActions}>
					<LanguageMenu {...atmosphereCastProps("paper", {radius: 12})} className={styles.round} />
					<ThemeToggle />
					<MotionToggle />
					<a {...atmosphereCastProps("paper", {radius: 12})} className={`${styles.round} ${styles.github}`} href={REPOSITORY} target="_blank" rel="noopener" aria-label="GitHub">
						<GitHubMark />
					</a>
					<Link {...atmosphereCastProps("foil", {radius: 12})} href="/login">
						{t("Sign in")}
					</Link>
				</div>
			</header>
			<main>
				<section className={styles.hero} id="demo" aria-labelledby="landing-title">
					<AtmosphereGlyphField placement="full" />
					<AssignStage />
				</section>
				<Belts abilities={abilities()} />
				<section className={styles.section} id="workflow" aria-labelledby="workflow-title">
					<div className={styles.head}>
						<Title id="workflow-title">{t("From issue to review")}</Title>
						<GameScene />
					</div>
					<Stairs steps={steps.map(({title, description}) => ({title, description}))} />
				</section>
				<NightShift />
				<Team />
				<WorkKinds />
				<Compare />
				<section className={styles.section} id="desktop" aria-labelledby="desktop-title">
					<Head
						id="desktop-title"
						title={t("On your machine")}
						lead={t("Domovoi stays in your system tray. Set a daily run limit and choose how many issues agents can work on at once.")}
					/>
					<DesktopPreview />
				</section>
				<HeavySlots />
				<Connect />
				<section className={styles.section} id="more" aria-labelledby="more-title">
					<Head id="more-title" title={t("Also in the house")} lead={t("The small things that keep a backlog in order.")} />
					<ul className={sections.cells}>
						{features.map(({icon, title, text}) => (
							<li key={title} {...atmosphereCastProps("paper", {group: "cells", join: "straight", radius: 16, hover: "foil"})}>
								<AtmosphereIcon name={icon} size={48} motion="hover" />
								<h3>{title}</h3>
								<p>{text}</p>
							</li>
						))}
					</ul>
				</section>
				<section className={styles.section} id="data" aria-labelledby="data-title">
					<Head
						id="data-title"
						title={t("What stays at home")}
						lead={t("Agents talk to Anthropic, OpenAI and Google under your own accounts. This is what Domovoi itself keeps, and where.")}
					/>
					<Crossing>
						{place(places[0])}
						{place(places[1])}
					</Crossing>
				</section>
				{release ? <Download release={release} /> : null}
				<OwnServer />
				<section className={`${styles.section} ${styles.duo} ${sections.faq}`} id="faq" aria-labelledby="faq-title">
					<div>
						<Title id="faq-title">{t("Questions")}</Title>
						<AtmosphereIcon name="help" size={96} />
					</div>
					<Questions questions={questions.map(({title, answer}) => ({title, answer}))} />
				</section>
				<section className={`${styles.section} ${sections.call}`} aria-labelledby="call-title">
					<AtmosphereGlyphField placement="full" />
					<div data-a00-glyph-quiet="">
						<Title id="call-title">{t("Let someone keep the house")}</Title>
					</div>
					<Trio names={[t("Claude"), "Codex", "Antigravity"]} />
					<div {...atmosphereCastProps("foil", {radius: 16})} className={sections.slab}>
						<Link {...atmosphereCastProps("ink", {radius: 12})} href="/login">
							{t("Open the tracker")}
						</Link>
						{release ? (
							<Link {...atmosphereCastProps("hole", {plain: true, radius: 12})} href="/#download">
								{t("Download the app")}
							</Link>
						) : null}
					</div>
				</section>
			</main>
			<LandingFooter release={release} />
		</AtmosphereCast>
	);
}

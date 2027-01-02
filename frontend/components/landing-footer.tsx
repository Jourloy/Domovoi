import {ArrowUpIcon} from "lucide-react";
import {AtmosphereFooter} from "@jourloy/00/components/AtmosphereFooter";
import {AtmosphereCastWord, atmosphereCastProps, type AtmosphereCastLetter} from "@jourloy/00/components/AtmosphereCast";
import {Link} from "@/components/navigation";
import {t} from "@/lib/language";
import {REPOSITORY, type Release} from "@/lib/releases";
import {PRODUCT_NAME} from "@/lib/format";
import {AgentMark} from "./agent-mark";
import {ProductMark} from "./icons";
import {MotionToggle, ThemeToggle} from "./landing-controls";
import {LanguageMenu} from "./language-menu";
import {Soul} from "./landing-soul";
import styles from "./landing-footer.module.css";
import landing from "./landing.module.css";

const EMAIL = "hello@jourloy.com";

const outside = (href: string, label: string) => ({href, label: `${label} ↗`, target: "_blank", rel: "noopener"});

/** The name of the product: the three agents are its round letters. */
const word: AtmosphereCastLetter[] = [
	{content: "d", tall: true},
	{content: <Soul mark="claude" />, foil: true},
	{content: "m", wide: true},
	{content: <Soul mark="codex" />, foil: true},
	{content: "v"},
	{content: <Soul mark="antigravity" />, foil: true},
	{content: "i", tall: true},
];

export function LandingFooter({release}: {release: Release | null}) {
	return (
		<AtmosphereFooter
			variant="cast"
			word={<AtmosphereCastWord letters={word} />}
			brand={{name: PRODUCT_NAME, mark: <ProductMark size={32} />, href: "/#top", ariaLabel: t("Domovoi, back to top")}}
			description={t("An issue tracker for people and coding agents, with a desktop app that runs the agents in your project folders.")}
			support={{
				title: t("Contact##us"),
				description: t("Questions, bugs and ideas about Domovoi."),
				links: [{href: `mailto:${EMAIL}`, label: EMAIL, emphasis: true}],
			}}
			groups={[
				{
					id: "product",
					title: t("Product"),
					links: [
						{href: "/#demo", label: t("Give an issue to an agent")},
						{href: "/#workflow", label: t("How it works")},
						{href: "/#night", label: t("The night shift")},
						{href: "/#team", label: t("Team")},
						{href: "/#work", label: t("Kinds of work")},
						{href: "/#compare", label: t("Model comparison")},
						{href: "/#more", label: t("All features")},
					],
				},
				{
					id: "app",
					title: t("Desktop app"),
					links: [
						{href: "/#desktop", label: t("Screens")},
						{href: "/#slots", label: t("Heavy slots")},
						{href: "/#mcp", label: t("MCP server")},
						{href: "/#data", label: t("Where your data lives")},
					],
				},
				{
					id: "downloads",
					title: t("Download"),
					links: release?.downloads.map(({name, hint, href}) => ({href, label: `${name}, ${hint}`})),
				},
				{
					id: "resources",
					title: t("Resources"),
					links: [
						{href: "/#faq", label: t("Questions")},
						{href: "/#own-server", label: t("Your own server")},
						outside(REPOSITORY, "GitHub"),
						outside("/llms.txt", t("Docs for AI agents")),
						outside("https://code.claude.com/docs", t("Claude Code docs")),
						outside("https://developers.openai.com/codex", t("Codex docs")),
						outside("https://antigravity.google/docs", t("Antigravity docs")),
					],
				},
				{
					id: "account",
					title: t("Account"),
					links: [
						{href: "/login", label: t("Sign in")},
						{href: "/login", label: t("Create a workspace")},
						outside("https://jourloy.com", t("Made by Jourloy")),
					],
				},
			]}
			copyright={release ? `© ${new Date().getFullYear()} Jourloy · Domovoi ${release.version}` : `© ${new Date().getFullYear()} Jourloy`}
			bottomContent={
				<>
					<Link href="/#top">
						{t("Back to top")}{" "}<ArrowUpIcon size={16} aria-hidden="true" />
					</Link>
					<LanguageMenu {...atmosphereCastProps("paper", {radius: 12})} className={landing.round} />
					<ThemeToggle />
					<MotionToggle />
				</>
			}
		>
			<div className={styles.works}>
				<p>{t("Works with")}</p>
				<ul>
					<li>
						<AgentMark mark="claude" /> Claude Code
					</li>
					<li>
						<AgentMark mark="codex" /> Codex
					</li>
					<li>
						<AgentMark mark="antigravity" /> Antigravity
					</li>
				</ul>
				<p>{t("These are products of Anthropic, OpenAI and Google. You use them under your own accounts.")}</p>
			</div>
		</AtmosphereFooter>
	);
}

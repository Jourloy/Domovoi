import {ArrowUpIcon} from "lucide-react";
import Link from "next/link";
import {AtmosphereFooter} from "@jourloy/00/components/AtmosphereFooter";
import {atmosphereDropGroupProps, atmosphereDropProps, atmosphereSkyProps} from "@jourloy/00/components/AtmosphereMerge";
import {AtmosphereWireHero} from "@jourloy/00/components/AtmosphereWireHero";
import type {Release} from "@/lib/releases";
import {PRODUCT_NAME} from "@/lib/format";
import {AgentMark} from "./agent-mark";
import {ProductMark} from "./icons";
import {MotionToggle} from "./landing-controls";
import styles from "./landing-footer.module.css";
import landing from "./landing.module.css";
import {ThemeMenu} from "./theme-menu";

const EMAIL = "hello@jourloy.com";

/** The form of the mark, from desktop/build/brand/geometry.json of the Domovoi repository: two walls and a block in their corner. */
const form = [{boxes: [[0, 0, 0, 1, 2, 2], [1, 1, 0, 2, 2, 2]]}, {box: [1, 0, 0, 2, 1, 1]}];

const outside = (href: string, label: string) => ({href, label: `${label} ↗`, target: "_blank", rel: "noopener"});

export function LandingFooter({release}: {release: Release | null}) {
	return (
		<div {...atmosphereSkyProps("night", 0.03)} className={styles.night}>
			<AtmosphereWireHero parts={form} seed="domovoi" maxHeight={0.82} />
			<AtmosphereFooter
				className={styles.footer}
				classNames={{grid: styles.grid, brandMark: styles.mark, bottom: styles.bottom, content: styles.extra}}
				brand={{name: PRODUCT_NAME, mark: <ProductMark size={32} />, href: "/#top", ariaLabel: `${PRODUCT_NAME}, back to top`}}
				description="An issue tracker for people and coding agents, with a desktop app that runs the agents in your project folders."
				support={{
					title: "Contact",
					description: "Questions, bugs and ideas about Domovoi.",
					links: [{href: `mailto:${EMAIL}`, label: EMAIL, emphasis: true}],
				}}
				groups={[
					{
						id: "product",
						title: "Product",
						links: [
							{href: "/#demo", label: "Give an issue to an agent"},
							{href: "/#workflow", label: "How it works"},
							{href: "/#night", label: "The night shift"},
							{href: "/#council", label: "Council"},
							{href: "/#work", label: "Kinds of work"},
							{href: "/#compare", label: "Model comparison"},
							{href: "/#more", label: "All features"},
						],
					},
					{
						id: "app",
						title: "Desktop app",
						links: [
							{href: "/#desktop", label: "Screens"},
							{href: "/#slots", label: "Heavy slots"},
							{href: "/#mcp", label: "MCP server"},
							{href: "/#data", label: "Where your data lives"},
						],
					},
					{
						id: "downloads",
						title: "Download",
						links: release?.downloads.map(({name, hint, href}) => ({href, label: `${name}, ${hint}`})),
					},
					{
						id: "resources",
						title: "Resources",
						links: [
							{href: "/#faq", label: "Questions"},
							outside("https://code.claude.com/docs", "Claude Code docs"),
							outside("https://developers.openai.com/codex", "Codex docs"),
							outside("https://antigravity.google/docs", "Antigravity docs"),
						],
					},
					{
						id: "account",
						title: "Account",
						links: [
							{href: "/login", label: "Sign in"},
							{href: "/login", label: "Create a workspace"},
							outside("https://jourloy.com", "Made by Jourloy"),
						],
					},
				]}
				copyright={`© ${new Date().getFullYear()} Jourloy${release ? ` · ${PRODUCT_NAME} ${release.version}` : ""}`}
				bottomContent={
					<div {...atmosphereDropGroupProps(26)} className={styles.controls}>
						<Link href="/#top">
							Back to top <ArrowUpIcon size={16} aria-hidden="true" />
						</Link>
						<ThemeMenu {...atmosphereDropProps()} className={landing.round} />
						<MotionToggle />
					</div>
				}
			>
				<div className={styles.works}>
					<p>Works with</p>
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
					<p>These are products of Anthropic, OpenAI and Google. You use them under your own accounts.</p>
				</div>
			</AtmosphereFooter>
		</div>
	);
}

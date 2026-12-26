"use client";

/*
 * The last step of a new project: while the API creates it, the scene plays the plan. The mark of the project shows pixel by
 * pixel, its name is typed, the stages come one after another along the line with their agents, and the result stays on the
 * screen. Under reduced motion and the pause of 00 the final picture shows at once (00.md §11.3).
 */
import {ArrowLeftIcon, ArrowRightIcon} from "lucide-react";
import {useEffect, useId, useState, type CSSProperties} from "react";
import {AtmosphereIcon, type AtmosphereIconName} from "@jourloy/00/components/AtmosphereIcon";
import {AtmosphereTypewriter} from "@jourloy/00/components/AtmosphereTypewriter";
import {AtmosphereWindow} from "@/components/cast/window";
import {Badge} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {FieldError} from "@jourloy/00/ui/field";
import {Spinner} from "@jourloy/00/ui/spinner";
import type {BuildStage, Member} from "@/lib/api";
import {buildStageNames} from "@/lib/builds";
import {count} from "@/lib/format";
import type {LabelLook} from "@/lib/labels";
import {t} from "@/lib/language";
import {UserAvatar} from "./icons";
import {LabelMark} from "./label";
import {sheet} from "@/components/cast/figures";
import app from "./app.module.css";
import label from "./label.module.css";
import styles from "./project-launch.module.css";

export type LaunchStage = {stage: BuildStage; by: string[]};

/** Icons from the catalog of 00 (§9.2): one meaning, one icon. */
export const stageIcons: Record<BuildStage, AtmosphereIconName> = {
	analysis: "analytics",
	analysis_review: "review",
	references: "overview",
	references_review: "review",
	planning: "commands",
	worker: "automation",
	building: "automation",
	assets: "layers",
	review: "ok",
	demo: "rec",
	done: "ok",
};

/** When the stages start to come, and how far apart. */
const START_MS = 900;
const STEP_MS = 420;
const ENTER_MS = 700;

/** 16 × 16 covers over the mark, one per pixel of its grid; they go in a fixed scattered order. */
const covers = Array.from({length: 256}, (_, place) => (place * 97) % 256);
/** The sparks fly out on a circle, a little further every other one. */
const sparks = Array.from({length: 16}, (_, place) => {
	const angle = (place / 16) * Math.PI * 2;
	const far = place % 2 ? 92 : 68;
	return {x: Math.round(Math.cos(angle) * far), y: Math.round(Math.sin(angle) * far)};
});

function still() {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.getAttribute("data-a00-motion") === "paused"
	);
}

export function ProjectLaunch({
	look,
	name,
	stack,
	stages,
	member,
	state,
	error,
	note,
	onOpen,
	onBack,
}: {
	look: LabelLook;
	name: string;
	stack: string[];
	stages: LaunchStage[];
	member: (id: string) => Member | undefined;
	state: "pending" | "done" | "failed";
	error?: string;
	note: string;
	onOpen: () => void;
	onBack: () => void;
}) {
	const titleId = useId();
	// The result waits for the whole plan to be shown, so the scene is not cut short by a fast answer.
	const [played, setPlayed] = useState(false);
	useEffect(() => {
		const timer = window.setTimeout(
			() => setPlayed(true),
			still() ? 0 : START_MS + stages.length * STEP_MS + ENTER_MS
		);
		return () => window.clearTimeout(timer);
	}, [stages.length]);
	const shown = played || state === "failed";
	const finished = shown && state === "done";

	return (
		<section
			className={styles.launch}
			aria-labelledby={titleId}
			data-state={shown ? state : "playing"}
			style={
				{
					"--count": stages.length,
					"--start": `${START_MS}ms`,
					"--step": `${STEP_MS}ms`,
				} as CSSProperties
			}
		>
			<div className={styles.hero}>
				<div {...sheet} className={`${label.look} ${label[look.color] ?? ""} ${styles.emblem}`}>
					<span className={styles.mark}>
						<LabelMark {...look} />
					</span>
					<span className={styles.covers} aria-hidden="true">
						{covers.map((order, place) => (
							<span key={place} style={{"--order": order} as CSSProperties} />
						))}
					</span>
					{finished ? (
						<span className={styles.sparks} aria-hidden="true">
							{sparks.map(({x, y}, place) => (
								<span
									key={place}
									style={{"--x": `${x}px`, "--y": `${y}px`} as CSSProperties}
								/>
							))}
						</span>
					) : null}
				</div>
				<p className={styles.kicker} role="status">
					{!shown || state === "pending"
						? t("Creating the project")
						: state === "done"
							? t("Project created")
							: t("Project not created")}
				</p>
				<h1 id={titleId} className={`${app.h1} ${styles.title}`}>
					<AtmosphereTypewriter text={name} delay={300} />
				</h1>
				{stack.length ? (
					<ul className={styles.stack} aria-label={t("Stack")}>
						{stack.map((item, place) => (
							<li key={item} style={{"--place": place} as CSSProperties}>
								<Badge variant="outline">{item}</Badge>
							</li>
						))}
					</ul>
				) : null}
			</div>

			<AtmosphereWindow
				title={t("Build plan")}
				titleAside={count(stages.length, ["stage", "stages"])}
				className={styles.plan}
				footer={
					<span className={styles.planFooter}>
						{finished ? t("The agent of the first stage starts") : t("The stages go in order")}
					</span>
				}
			>
				<ol className={styles.track}>
					<span className={styles.line} aria-hidden="true">
						<span className={styles.fill} />
					</span>
					{stages.map(({stage, by}, place) => (
						<li
							key={stage}
							className={styles.row}
							data-first={place === 0 || undefined}
							style={{"--place": place} as CSSProperties}
						>
							<span className={styles.marker} aria-hidden="true">
								{String(place + 1).padStart(2, "0")}
							</span>
							<AtmosphereIcon
								name={stageIcons[stage]}
								size={16}
								motion="never"
								className={styles.icon}
							/>
							<span className={styles.stageName}>{buildStageNames[stage]}</span>
							<span className={styles.who}>
								{by.length ? (
									by.map(id => {
										const agent = member(id);
										return (
											<span key={id} className={styles.agent}>
												<UserAvatar user={agent ?? null} size="lg" />
												<span className={styles.agentName}>
													{agent?.name ?? t("Agent")}
												</span>
											</span>
										);
									})
								) : (
									<span className={styles.you}>{t("Your decision")}</span>
								)}
							</span>
						</li>
					))}
				</ol>
			</AtmosphereWindow>

			<footer className={styles.result} data-shown={shown || undefined}>
				{!shown ? null : state === "pending" ? (
					<p className={styles.waiting}>
						<Spinner size={16} aria-hidden="true" />
						{t("Saving the project…")}
					</p>
				) : state === "done" ? (
					<>
						<p className={app.muted}>{note}</p>
						<Button size="lg" onClick={onOpen} autoFocus>
							{t("Open project")}
							<ArrowRightIcon aria-hidden="true" strokeWidth={1.5} />
						</Button>
					</>
				) : (
					<>
						<FieldError>{error}</FieldError>
						<Button variant="outline" onClick={onBack} autoFocus>
							<ArrowLeftIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Back to setup")}
						</Button>
					</>
				)}
			</footer>
		</section>
	);
}

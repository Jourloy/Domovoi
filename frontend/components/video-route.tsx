"use client";

import {useEffect, useState, type CSSProperties} from "react";
import {PauseIcon, PlayIcon, RotateCcwIcon} from "lucide-react";
import {AtmosphereIcon, type AtmosphereIconName} from "@jourloy/00/components/AtmosphereIcon";
import {Button} from "@/components/cast/button";
import type {User, VideoStage, WorkStage} from "@/lib/api";
import {t} from "@/lib/language";
import {routeSteps, stageNames, stageOrder} from "@/lib/videos";
import {UserAvatar} from "./icons";
import styles from "./video-route.module.css";

export const stageIcons: Record<VideoStage, AtmosphereIconName> = {
	idea: "commands",
	brief: "document",
	brief_review: "review",
	production: "camera",
	video_check: "review",
	review: "detection",
	localization: "speech",
	publication: "live",
	published: "video-clip",
};
const STEP_MS = 1500;

/** Shows how a video goes through the stages that are on: once when it opens and again when they change. */
export function VideoRoute({enabled, who}: {enabled: WorkStage[]; who: (stage: WorkStage) => User | null}) {
	const steps = routeSteps(enabled, stage => who(stage)?.name ?? null);
	const [index, setIndex] = useState(0);
	const [playing, setPlaying] = useState(false);
	const route = enabled.join();
	const last = steps.length - 1;

	useEffect(() => {
		setIndex(0);
		const still =
			window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
			document.documentElement.dataset.a00Motion === "paused";
		setPlaying(!still);
	}, [route]);
	useEffect(() => {
		if (!playing) return;
		if (index >= last) {
			setPlaying(false);
			return;
		}
		const timer = setTimeout(() => setIndex(index + 1), STEP_MS);
		return () => clearTimeout(timer);
	}, [playing, index, last]);

	const {at, text, by} = steps[Math.min(index, last)];
	const place = stageOrder.indexOf(at);
	// A step back is a return for corrections.
	const back = index > 0 && stageOrder.indexOf(steps[index - 1]?.at ?? at) > place;
	const ended = index >= last;

	return (
		<div className={styles.route} role="group" aria-label={t("Path of the video through the stages")}>
			<ol className={styles.track} style={{"--at": place, "--stops": stageOrder.length} as CSSProperties}>
				<li aria-hidden="true" className={`${styles.token} ${back ? styles.back : ""}`} />
				{stageOrder.map((stage, number) => {
					const off = stage !== "idea" && stage !== "published" && !enabled.includes(stage);
					const state = off ? styles.off : number === place ? styles.now : number < place ? styles.done : "";
					return (
						<li key={stage} className={`${styles.stop} ${state}`} title={stageNames[stage]}>
							<AtmosphereIcon name={stageIcons[stage]} size={16} motion="never" label={stageNames[stage]} />
							{off ? <span className={styles.srOnly}>{t(", stage is off")}</span> : null}
						</li>
					);
				})}
			</ol>
			<div className={styles.caption}>
				<p key={index} className={styles.text}>
					{by ? <UserAvatar user={who(by)} size="sm" /> : null}
					{text}
				</p>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					aria-label={playing ? t("Stop the walkthrough") : ended ? t("Show the path again") : t("Show the path of the video")}
					onClick={() => {
						if (ended) setIndex(0);
						setPlaying(!playing);
					}}
				>
					{playing ? (
						<PauseIcon aria-hidden="true" strokeWidth={1.5} />
					) : ended ? (
						<RotateCcwIcon aria-hidden="true" strokeWidth={1.5} />
					) : (
						<PlayIcon aria-hidden="true" strokeWidth={1.5} />
					)}
				</Button>
			</div>
		</div>
	);
}

"use client";

import {HourglassIcon} from "lucide-react";
import {useEffect, useId, useState} from "react";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Input} from "@jourloy/00/ui/input";
import {Popover, PopoverContent, PopoverTrigger} from "@jourloy/00/ui/popover";
import {api, type IssueBrief} from "@/lib/api";
import {startedStep} from "@/lib/format";
import {t} from "@/lib/language";
import {StatusIcon} from "./icons";
import {useWorkspace} from "./workspace";
import styles from "./pickers.module.css";

/** Which issues an issue waits for: agents do not take it until all of them are closed. */
export function BlockersPicker({
	value,
	onChange,
	issue,
	projectId,
	layout = "row",
}: {
	value: IssueBrief[];
	onChange: (blockers: IssueBrief[]) => void;
	/** The identifier of the issue itself, which cannot wait for itself. */
	issue?: string;
	/** Its open issues are offered before anything is typed. */
	projectId: string | null;
	layout?: "row" | "chip";
}) {
	const text = value.length ? value.map(item => item.identifier).join(", ") : t("None");
	return (
		<Popover>
			<PopoverTrigger
				render={<Button variant={layout === "chip" ? "outline" : "ghost"} size="sm" className={styles[layout]} />}
				aria-label={t("Waits for issue: {text}", {text})}
			>
				<HourglassIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span className={styles.text}>{layout === "row" ? text : value.length ? t("Waits for {text}", {text}) : t("Waits for nothing")}</span>
			</PopoverTrigger>
			<PopoverContent aria-label={t("Issues this one waits for")} className={styles.popover}>
				<BlockerOptions value={value} onChange={onChange} issue={issue} projectId={projectId} />
			</PopoverContent>
		</Popover>
	);
}

/** Mounted while the popover is open: the issues are read only then. */
function BlockerOptions({value, onChange, issue, projectId}: Omit<Parameters<typeof BlockersPicker>[0], "layout">) {
	const ws = useWorkspace();
	const id = useId();
	const [query, setQuery] = useState("");
	const [found, setFound] = useState<IssueBrief[] | "loading" | "failed">("loading");
	const q = query.trim();

	useEffect(() => {
		let stale = false;
		const timer = setTimeout(
			async () => {
				try {
					const issues = await api.findIssues(
						ws.slug,
						q ? {q} : {statusType: ["backlog", "unstarted", "started"], project: projectId ? [projectId] : undefined}
					);
					if (!stale) setFound(issues);
				} catch {
					if (!stale) setFound("failed");
				}
			},
			q ? 200 : 0
		);
		return () => {
			stale = true;
			clearTimeout(timer);
		};
	}, [ws.slug, q, projectId]);

	const chosen = new Set(value.map(item => item.id));
	const others = Array.isArray(found) ? found.filter(item => !chosen.has(item.id) && item.identifier !== issue) : [];

	return (
		<>
			<Input
				aria-label={t("Find an issue")}
				placeholder={t("Number or title")}
				value={query}
				onChange={event => setQuery(event.target.value)}
			/>
			<ul className={styles.checkList}>
				{[...value, ...others].map(item => (
					<li key={item.id}>
						<label className={styles.check} htmlFor={`${id}-${item.id}`}>
							<Checkbox
								id={`${id}-${item.id}`}
								checked={chosen.has(item.id)}
								onCheckedChange={on => onChange(on ? [...value, item] : value.filter(other => other.id !== item.id))}
							/>
							<StatusIcon type={item.status.type} name={item.status.name} step={startedStep(item.status, ws.statuses)} />
							<span className={styles.blocker}>
								<span className={styles.blockerId}>{item.identifier}</span> {item.title}
							</span>
						</label>
					</li>
				))}
			</ul>
			{found === "failed" ? (
				<p className={styles.hint}>{t("Could not load issues. Change the search to try again.")}</p>
			) : Array.isArray(found) && !others.length && (q || !value.length) ? (
				<p className={styles.hint}>{q ? t("No such issues.") : t("No other open issues. Find a closed one by its number or title.")}</p>
			) : null}
			<p className={styles.hint}>{t("Agents take the issue once every selected one is done or canceled.")}</p>
		</>
	);
}

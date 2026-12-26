"use client";

import {MonitorIcon} from "lucide-react";
import {useId} from "react";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Popover, PopoverContent, PopoverTrigger} from "@jourloy/00/ui/popover";
import {ableComputers, computersOf, requirementsOf} from "@/lib/automation";
import {t} from "@/lib/language";
import {useAutomation} from "./automation";
import styles from "./pickers.module.css";

/** Which computer an issue needs: only the agents of one that has all of this work on it. */
export function RequirementsPicker({
	value,
	onChange,
	layout = "row",
}: {
	value: string[];
	onChange: (requires: string[]) => void;
	layout?: "row" | "chip";
}) {
	const text = value.length ? value.join(", ") : t("Any computer");
	return (
		<Popover>
			<PopoverTrigger
				render={<Button variant={layout === "chip" ? "outline" : "ghost"} size="sm" className={styles[layout]} />}
				aria-label={t("Computer: {text}", {text})}
			>
				<MonitorIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span className={styles.text}>{text}</span>
			</PopoverTrigger>
			<PopoverContent aria-label={t("What the computer must have")} className={styles.popover}>
				<RequirementOptions value={value} onChange={onChange} />
			</PopoverContent>
		</Popover>
	);
}

/** Mounted while the popover is open: the computers are read only then. */
function RequirementOptions({value, onChange}: Omit<Parameters<typeof RequirementsPicker>[0], "layout">) {
	const id = useId();
	const [state] = useAutomation();
	const known = requirementsOf(computersOf(state));
	// What no computer has any more can still be taken off.
	const gone = value.filter(name => !known.some(item => item.name.toLowerCase() === name.toLowerCase()));
	const isChosen = (name: string) => value.some(item => item.toLowerCase() === name.toLowerCase());
	const toggle = (name: string, on: boolean) =>
		onChange(on ? [...value, name] : value.filter(item => item.toLowerCase() !== name.toLowerCase()));

	return (
		<>
			{state ? (
				<ul className={styles.checkList}>
					{[...known, ...gone.map(name => ({name, computers: []}))].map(({name, computers}) => (
						<li key={name}>
							<label className={styles.check} htmlFor={`${id}-${name}`}>
								<Checkbox id={`${id}-${name}`} checked={isChosen(name)} onCheckedChange={on => toggle(name, on)} />
								<span className={styles.blocker}>
									{name}{" "}
									<span className={styles.owners}>{computers.map(item => item.name).join(", ") || t("no computer")}</span>
								</span>
							</label>
						</li>
					))}
				</ul>
			) : (
				<p className={styles.hint}>{t("Loading computers…")}</p>
			)}
			<p className={styles.hint}>
				{state && !known.length
					? t("No computers yet. Install the Domovoi app on one and sign in.")
					: t("Only agents on a computer that has everything selected work on the issue. Tags are added in the agent settings.")}
			</p>
		</>
	);
}

/** Says that nobody can take the issue; nothing while somebody can. */
export function RequirementsTrouble({requires, projectId}: {requires: string[]; projectId: string | null}) {
	return requires.length && projectId ? <Trouble requires={requires} projectId={projectId} /> : null;
}

function Trouble({requires, projectId}: {requires: string[]; projectId: string}) {
	const [state] = useAutomation();
	if (!state?.automation?.projects.includes(projectId) || ableComputers(state, projectId, requires).length) return null;
	return <p className={styles.trouble}>{t("No computer of the project has this, so the issue waits.")}</p>;
}

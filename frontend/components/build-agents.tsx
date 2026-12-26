"use client";

import {useId, useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/cast/dialog";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {api, errorText, type Build} from "@/lib/api";
import {buildAgents, buildRoles, type BuildRole} from "@/lib/builds";
import {t} from "@/lib/language";
import {canDraw} from "@/lib/models";
import {useAutomation} from "./automation";
import {announceIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./projects.module.css";

/** Gives the stages of a project that are still ahead, and the one in progress, to other agents. */
export function BuildAgentsDialog({
	build,
	onClose,
	onSaved,
}: {
	build: Build;
	onClose: () => void;
	onSaved?: (build: Build) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [automation] = useAutomation();
	// The roles stay as they were when the dialog opened, even if the build moves on behind it.
	const [opened] = useState(build);
	const [chosen, setChosen] = useState<Partial<Record<BuildRole["key"], string>>>({});
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const roles = buildRoles(opened);
	const enabled = ws.members.filter(
		member =>
			member.kind === "app" &&
			automation?.automation?.agents.some(agent => agent.id === member.id && agent.enabled)
	);
	const changes = buildAgents(opened, chosen);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			const saved = await api.saveBuildAgents(ws.slug, opened.identifier, changes);
			announceIssuesChanged();
			onSaved?.(saved.build);
			onClose();
		} catch (cause) {
			setError(errorText(cause, t("Could not replace the agents. Try again.")));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<form className={app.createForm} onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>{t("Project agents")}</DialogTitle>
						<DialogDescription>
							{t("If you replace an agent that is working now, the new one starts its stage over. Results of finished stages are kept.")}
						</DialogDescription>
					</DialogHeader>
					<div className={styles.roles}>
						{roles.map(({key, name, agentId, draws, active}) => {
							const fits = draws ? enabled.filter(canDraw) : enabled;
							const current = agentId && !fits.some(agent => agent.id === agentId) ? agentId : null;
							return (
								<Field key={key}>
									<FieldLabel htmlFor={`${id}-${key}`}>{name}</FieldLabel>
									<NativeSelect
										id={`${id}-${key}`}
										value={chosen[key] ?? agentId ?? ""}
										onChange={event => setChosen(value => ({...value, [key]: event.target.value}))}
									>
										{current ? (
											<NativeSelectOption value={current}>
												{ws.member(current)?.name ?? t("Agent")}
												{automation ? t(" (off)") : ""}
											</NativeSelectOption>
										) : null}
										{fits.map(agent => (
											<NativeSelectOption key={agent.id} value={agent.id}>
												{agent.name}
											</NativeSelectOption>
										))}
									</NativeSelect>
									{active ? <FieldDescription>{t("This agent's stage is running now")}</FieldDescription> : null}
									{draws && automation && fits.length < 2 ? (
										<FieldDescription>
											{t("Only Codex and Antigravity can draw. To choose the other one, turn it on in the agent settings.")}
										</FieldDescription>
									) : null}
								</Field>
							);
						})}
					</div>
					{error ? <FieldError>{error}</FieldError> : null}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							{t("Cancel")}
						</Button>
						<Button
							type="submit"
							disabled={busy || !Object.keys(changes).length}
							aria-busy={busy || undefined}
						>
							{t("Replace agents")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

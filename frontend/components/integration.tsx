"use client";

import {useEffect, useId, useState} from "react";
import {Button} from "@/components/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Spinner} from "@jourloy/00/ui/spinner";
import {api, errorText, type Integration, type Project} from "@/lib/api";
import {rich, t} from "@/lib/language";
import {Confirm} from "./confirm";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./bug-intake.module.css";

const DOCS = "https://github.com/Jourloy/Domovoi/blob/main/docs/integrations.md";

/** An outside service whose orders an agent does in this project. What to do with them is in a handler on the computer. */
export function IntegrationDialog({project, onClose}: {project: Project; onClose: () => void}) {
	const ws = useWorkspace();
	const id = useId();
	const [saved, setSaved] = useState<Integration | null>();
	const [agents, setAgents] = useState<{id: string; name: string}[]>([]);
	const [input, setInput] = useState<Integration>({name: "", origin: "", agentId: ""});
	const [token, setToken] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		let live = true;
		Promise.all([api.integration(ws.slug, project.id), api.automation(ws.slug), api.agents(ws.slug)]).then(
			([{integration}, {automation}, {agents}]) => {
				if (!live) return;
				const enabled = agents.filter(agent => automation?.agents.some(item => item.id === agent.id && item.enabled));
				setAgents(enabled);
				setInput(integration ?? {name: "", origin: "", agentId: enabled[0]?.id ?? ""});
				setSaved(integration);
			},
			cause => {if (live) setError(errorText(cause, t("Could not load the settings.")));},
		);
		return () => {live = false;};
	}, [project.id, ws.slug]);

	async function run(work: () => Promise<void>) {
		setBusy(true);
		setError("");
		try {
			await work();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the settings.")));
		} finally {
			setBusy(false);
		}
	}
	const connect = () => run(async () => {
		const {integration, token} = await api.connectIntegration(ws.slug, project.id, input);
		setSaved(integration);
		setInput(integration);
		setToken(token);
	});
	const disconnect = () => run(async () => {
		await api.disconnectIntegration(ws.slug, project.id);
		setSaved(null);
		setToken("");
	});
	const ready = Boolean(input.name.trim() && input.origin.trim() && input.agentId) && !busy;

	return (
		<Dialog open onOpenChange={open => {if (!open) onClose();}}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				<DialogHeader>
					<DialogTitle>{t("Integration")}</DialogTitle>
					<DialogDescription>
						{rich("Your service sends orders, and an agent does them on the computer of the “{name}” project one at a time, outside the common queue. Pauses and the daily limit still apply. <a>How to make an integration</a>", {name: project.name, a: text => <a href={DOCS} target="_blank" rel="noreferrer">{text}</a>})}
					</DialogDescription>
				</DialogHeader>
				{saved === undefined ? !error && <div className={styles.loading}><Spinner aria-label={t("Loading")} /></div> : (
					<div className={styles.body}>
						<Field>
							<FieldLabel htmlFor={`${id}-name`}>{t("Name##of a thing")}</FieldLabel>
							<Input id={`${id}-name`} value={input.name} placeholder={"my-shop"} maxLength={40} autoComplete="off" spellCheck={false}
								onChange={event => setInput({...input, name: event.target.value})} />
							<FieldDescription>
								{t("The handler’s folder on the computer has the same name. The app opens its place: Settings → Integrations.")}
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-origin`}>{t("Service address")}</FieldLabel>
							<Input id={`${id}-origin`} type="url" value={input.origin} placeholder="https://example.com" autoComplete="off"
								onChange={event => setInput({...input, origin: event.target.value})} />
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-agent`}>{t("Agent")}</FieldLabel>
							<NativeSelect id={`${id}-agent`} value={input.agentId} onChange={event => setInput({...input, agentId: event.target.value})}>
								{agents.map(agent => <NativeSelectOption key={agent.id} value={agent.id}>{agent.name}</NativeSelectOption>)}
							</NativeSelect>
							{agents.length === 0 && <FieldDescription>{t("Turn on an agent and the project in the agent settings.")}</FieldDescription>}
						</Field>
						{token && <Field>
							<FieldLabel>{t("Project key")}</FieldLabel>
							<code className={app.secret}>{token}</code>
							<FieldDescription>{t("Save it on the service’s server. It is shown only now.")}</FieldDescription>
						</Field>}
					</div>
				)}
				{error && <p role="alert">{error}</p>}
				<DialogFooter>
					{saved ? <>
						<Confirm trigger={<Button variant="ghost" className={styles.off} disabled={busy}>{t("Disconnect")}</Button>} title={t("Disconnect the integration?")}
							description={t("New orders will stop coming, and the ones that wait will stay on hold.")} action={t("Disconnect")} onConfirm={() => void disconnect()} />
						<Confirm trigger={<Button variant="outline" disabled={!ready}>{t("Save with a new key")}</Button>} title={t("Replace the project key?")}
							description={t("The old key will stop accepting orders at once.")} action={t("Replace")} onConfirm={() => void connect()} />
					</> : saved === null && <Button disabled={!ready} onClick={() => void connect()}>{t("Connect")}</Button>}
					<Button variant="outline" onClick={onClose}>{t("Close")}</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

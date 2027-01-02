"use client";

import {CopyIcon, PlusIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Spinner} from "@jourloy/00/ui/spinner";
import {api, type Agent} from "@/lib/api";
import {computersOf} from "@/lib/automation";
import {ago} from "@/lib/format";
import {t} from "@/lib/language";
import {useAutomation} from "./automation";
import {Confirm} from "./confirm";
import {copy, failed} from "./feedback";
import {UserAvatar} from "./icons";
import {NameEditor} from "./name-editor";
import {Panel} from "./settings-panel";
import {useWorkspace} from "./workspace";
import styles from "./app.module.css";
import own from "./settings.module.css";

function SecretKey({value, onClose}: {value: string | null; onClose: () => void}) {
	return (
		<Dialog open={value !== null} onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Agent key")}</DialogTitle>
					<DialogDescription>
						{t("The key is shown only once. Save it in the agent's settings: nobody can see it after you close this window.")}
					</DialogDescription>
				</DialogHeader>
				<code className={styles.secret}>{value}</code>
				<DialogFooter>
					<Button variant="outline" onClick={() => value && void copy(value, t("Key"))}>
						<CopyIcon aria-hidden="true" strokeWidth={1.5} />
						{t("Copy")}
					</Button>
					<Button onClick={onClose}>{t("Done")}</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** Agents for other programs, through the API or MCP, and the names and keys of all of them. */
export function ProgramsSettings() {
	const ws = useWorkspace();
	const id = useId();
	const [automation] = useAutomation();
	/** The tray app gets the keys of its agents itself, through the browser. */
	const inApp = (agent: Agent) => computersOf(automation).some(computer => computer.agents.some(item => item.id === agent.id));
	const [agents, setAgents] = useState<Agent[] | null>(null);
	const [name, setName] = useState("");
	const [secret, setSecret] = useState<string | null>(null);
	const [origin, setOrigin] = useState("");

	const load = useCallback(async () => {
		try {
			setAgents((await api.agents(ws.slug)).agents);
		} catch (cause) {
			failed(cause, t("Could not load the agents."));
			setAgents([]);
		}
	}, [ws.slug]);
	useEffect(() => {
		setOrigin(window.location.origin);
		void load();
	}, [load]);

	const create = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) return;
		try {
			const result = await api.createAgent(ws.slug, name.trim());
			setSecret(result.key);
			setName("");
			await Promise.all([load(), ws.reload()]);
		} catch (cause) {
			failed(cause, t("Could not add the agent."));
		}
	};
	const newKey = (agent: Agent) =>
		api
			.createKey(ws.slug, agent.id)
			.then(result => {
				setSecret(result.key);
				return load();
			})
			.catch(cause => failed(cause, t("Could not issue a key.")));

	return (
		<>
			<Panel
				title={t("Connect a program")}
				note={t("The Domovoi app adds its agents and gets their keys on its own. Any other program needs an agent of its own: a member with a name and a key, to whom issues are assigned.")}
			>
			<form className={`${styles.inline} ${styles.form}`} onSubmit={create}>
				<Field>
					<FieldLabel htmlFor={id}>{t("Agent name")}</FieldLabel>
					<Input id={id} value={name} maxLength={80} placeholder={t("For example, codex")} onChange={event => setName(event.target.value)} />
				</Field>
				<Button type="submit" disabled={!name.trim()}>
					<PlusIcon aria-hidden="true" strokeWidth={1.5} />
					{t("Add agent")}
				</Button>
			</form>
			<dl className={styles.stack}>
				<div>
					<dt className={styles.rowName}>{t("MCP address")}</dt>
					<dd className={styles.inline}>
						<code className={styles.secret}>{origin}/api/v1/mcp</code>
						<Button variant="outline" onClick={() => void copy(`${origin}/api/v1/mcp`, t("Address"))}>
							<CopyIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Copy")}
						</Button>
					</dd>
				</div>
				<div>
					<dt className={styles.rowName}>{t("Request header")}</dt>
					<dd className={styles.muted}>{t("Authorization: Bearer and the agent key")}</dd>
				</div>
				<div>
					<dt className={styles.rowName}>{t("Docs for AI agents")}</dt>
					<dd className={styles.inline}>
						<code className={styles.secret}>{origin}/llms.txt</code>
						<Button variant="outline" onClick={() => void copy(`${origin}/llms.txt`, t("Address"))}>
							<CopyIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Copy")}
						</Button>
					</dd>
				</div>
			</dl>
			<p className={styles.muted}>
				{t("Claude Code, Codex and Antigravity on a computer with the Domovoi app connect to MCP without a key. The command for each agent is in the app, on the Agents page.")}
			</p>
			</Panel>
			<Panel title={t("Names and keys")} note={t("A key gives access only to this workspace. To cut off the app on a lost computer, disconnect the computer.")}>
			{agents === null ? (
				<p className={styles.muted} role="status">
					<Spinner aria-hidden="true" />{" "}{t("Loading agents")}
				</p>
			) : agents.length === 0 ? (
				<p className={styles.muted}>{t("No agents yet.")}</p>
			) : (
				agents.map(agent => (
					<details key={agent.id} className={own.fold} open={Boolean(automation) && !inApp(agent)}>
						<summary>
							<UserAvatar user={agent} size="lg" />
							<h4 className={styles.rowName}>{agent.name}</h4>
							{inApp(agent) ? <span className={styles.muted}>{t("The app issues the key")}</span> : null}
						</summary>
						<NameEditor
							label={t("Agent name")}
							value={agent.name}
							onSave={next =>
								api
									.renameAgent(ws.slug, agent.id, next)
									.then(() => Promise.all([load(), ws.reload()]))
									.then(() => undefined)
									.catch(cause => failed(cause, t("Could not rename the agent.")))
							}
						/>
						{agent.keys.length ? (
							<ul className={own.list} aria-label={t("Keys of agent {name}", {name: agent.name})}>
								{agent.keys.map(key => (
									<li key={key.id} className={styles.rowItem}>
										<span className={styles.rowMain}>
											<code>{key.prefix}…</code>
										</span>
										<span className={styles.muted}>
											{key.lastUsedAt ? t("issued {ago}, used {ago2}", {ago: ago(key.createdAt), ago2: ago(key.lastUsedAt)}) : t("issued {ago}, never used", {ago: ago(key.createdAt)})}
										</span>
										<span className={styles.rowActions}>
											<Confirm
												trigger={<Button variant="ghost" size="sm">{t("Revoke")}</Button>}
												title={t("Revoke the key?")}
												description={t("Agent {name} will not be able to use this key. Its other keys will keep working.", {name: agent.name})}
												action={t("Revoke")}
												onConfirm={() =>
													void api
														.revokeKey(ws.slug, agent.id, key.id)
														.then(load)
														.catch(cause => failed(cause, t("Could not revoke the key.")))
												}
											/>
										</span>
									</li>
								))}
							</ul>
						) : (
							<p className={styles.muted}>
								{inApp(agent)
									? t("No active keys. Sign in to the Domovoi app again so that it gets a new one.")
									: t("No active keys. Issue a new one so that the agent can work again.")}
							</p>
						)}
						<div className={own.cardActions}>
							{inApp(agent) ? null : (
								<Button variant="outline" size="sm" onClick={() => void newKey(agent)}>
									{t("New key")}
								</Button>
							)}
							<Confirm
								trigger={<Button variant="ghost" size="sm">{t("Disconnect")}</Button>}
								title={t("Disconnect agent {name}?", {name: agent.name})}
								description={t("All its keys will stop working, and its issues will have no assignee. Comments and authorship will stay.")}
								action={t("Disconnect")}
								onConfirm={() =>
									void api
										.disableAgent(ws.slug, agent.id)
										.then(() => Promise.all([load(), ws.reload()]))
										.catch(cause => failed(cause, t("Could not disconnect the agent.")))
								}
							/>
						</div>
					</details>
				))
			)}
			</Panel>
			<SecretKey value={secret} onClose={() => setSecret(null)} />
		</>
	);
}


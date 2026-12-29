"use client";

import {CopyIcon, PlusIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Spinner} from "@jourloy/00/ui/spinner";
import {Link} from "@/components/navigation";
import {api, type Assistant} from "@/lib/api";
import {ago, formatDateTime} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {loadRelease} from "@/lib/release-action";
import {AssistantAccess} from "./assistant-access";
import {CopyPrompt} from "./assistant-prompt";
import {Confirm} from "./confirm";
import {copy, failed} from "./feedback";
import {Panel} from "./settings-panel";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import own from "./settings.module.css";

type Invited = {assistant: Assistant; code: string};

/** AI assistants, connected from where they live or with an app: which projects each of them sees, and how to connect one more. */
export function AssistantsSettings() {
	const ws = useWorkspace();
	const [assistants, setAssistants] = useState<Assistant[] | null>(null);
	const [connector, setConnector] = useState<string | null>(null);
	/** `null` while there is no release with the app for assistants. */
	const [script, setScript] = useState<string | null>(null);
	const [editing, setEditing] = useState<Assistant | "new" | null>(null);
	const [invited, setInvited] = useState<Invited | null>(null);

	const load = useCallback(async () => {
		try {
			const found = await api.assistants(ws.slug);
			setAssistants(found.assistants);
			setConnector(found.connector);
		} catch (cause) {
			failed(cause, t("Could not load the assistants."));
			setAssistants([]);
		}
	}, [ws.slug]);
	useEffect(() => {
		void load();
		loadRelease().then(release => setScript(release?.assistant ?? null), () => {});
	}, [load]);

	const invite = async (assistant: Assistant) => {
		try {
			setInvited(await api.inviteAssistant(ws.slug, assistant.id));
			await load();
		} catch (cause) {
			failed(cause, t("Could not make an invite. Try again."));
		}
	};
	const state = (assistant: Assistant) => {
		const names = ws.projects.filter(project => assistant.projects.includes(project.id)).map(project => project.name);
		return [
			assistant.connector === "" ? t("a program on a computer") : assistant.connector,
			names.join(", ") || t("no projects"),
			assistant.readOnly ? t("only reads") : null,
			assistant.connected
				? assistant.lastUsedAt ? t("active {ago}", {ago: ago(assistant.lastUsedAt)}) : t("connected")
				: assistant.codeExpiresAt ? t("invite until {dateTime}", {dateTime: formatDateTime(assistant.codeExpiresAt)}) : t("not connected"),
		].filter(Boolean).join(" · ");
	};

	return (
		<>
			<Panel
				note={t("An assistant works with the projects you choose for it: writes issues, articles and posts, keeps contacts and correspondence. It never takes issues to do, and articles still wait for you to accept them.")}
			>
				{assistants === null ? (
					<p className={app.muted} role="status">
						<Spinner aria-hidden="true" /> {t("Loading assistants")}
					</p>
				) : assistants.length ? (
					<ul className={app.rows} aria-label={t("Assistants")}>
						{assistants.map(assistant => (
							<li key={assistant.id} className={app.rowItem}>
								<span className={`${app.rowMain} ${own.rowText}`}>
									<span className={own.rowTitle}>{assistant.name}</span>
									<span className={own.quiet}>{state(assistant)}</span>
								</span>
								<span className={app.rowActions}>
									<Button variant="outline" size="sm" aria-label={t("Set up “{name}”", {name: assistant.name})} onClick={() => setEditing(assistant)}>
										{t("Set up")}
									</Button>
									{assistant.connector === null ? (
										<Button variant="outline" size="sm" onClick={() => void invite(assistant)}>
											{t("New invite")}
										</Button>
									) : null}
									<Confirm
										trigger={<Button variant="ghost" size="sm">{t("Disconnect")}</Button>}
										title={t("Disconnect {name}?", {name: assistant.name})}
										description={t("It will lose access to your projects at once. What it has written will stay.")}
										action={t("Disconnect")}
										onConfirm={() =>
											void api
												.removeAssistant(ws.slug, assistant.id)
												.then(load)
												.catch(cause => failed(cause, t("Could not disconnect the assistant.")))
										}
									/>
								</span>
							</li>
						))}
					</ul>
				) : null}
			</Panel>
			{assistants && connector ? <ConnectorPanel address={connector} /> : null}
			<Panel
				title={t("With a computer of its own")}
				note={t("Such an assistant, a ChatGPT dot for example, installs a small app there and connects with an invite.")}
			>
				{ws.projects.length ? (
					<div>
						<Button onClick={() => setEditing("new")}>
							<PlusIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Invite an assistant")}
						</Button>
					</div>
				) : (
					<p className={app.muted}>
						{rich("No projects yet. <a>Create project</a>", {a: text => <Link href={`/w/${ws.slug}/projects`}>{text}</Link>})}
					</p>
				)}
			</Panel>
			{editing ? (
				<AssistantDialog
					assistant={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
					onSaved={async result => {
						setEditing(null);
						if (result.code) setInvited({assistant: result.assistant, code: result.code});
						await load();
					}}
				/>
			) : null}
			{invited ? (
				<InviteDialog
					invited={invited}
					script={script}
					onClose={() => {
						setInvited(null);
						void load();
					}}
				/>
			) : null}
		</>
	);
}

/** For assistants in a browser and programs that can sign in by themselves. */
function ConnectorPanel({address}: {address: string}) {
	const command = `claude mcp add --transport http domovoi ${address}`;
	const button = (text: string, what: string) => (
		<Button variant="outline" size="sm" onClick={() => void copy(text, what)}>
			<CopyIcon aria-hidden="true" strokeWidth={1.5} />
			{t("Copy")}
		</Button>
	);
	return (
		<Panel
			title={t("In a browser: Claude, ChatGPT and others")}
			note={t("Add Domovoi as a connector where you talk to the assistant. It needs only this address: then a page opens here, where you choose the projects.")}
		>
			<div className={app.inline}>
				<code className={app.secret}>{address}</code>
				{button(address, t("Address"))}
			</div>
			{address.startsWith("https://") ? null : (
				<p className={app.muted}>{t("Assistants in a browser come from the internet and need an address with https. Only programs on your own network can use this one.")}</p>
			)}
			<dl className={app.stack}>
				<div>
					<dt className={app.rowName}>Claude</dt>
					<dd className={app.muted}>{t("Customize → Connectors → Add custom connector: paste the address and press Connect.")}</dd>
				</div>
				<div>
					<dt className={app.rowName}>ChatGPT</dt>
					<dd className={app.muted}>{t("Plugins → + → Add custom MCP server: paste the address and choose OAuth.")}</dd>
				</div>
				<div>
					<dt className={app.rowName}>Claude Code</dt>
					<dd className={app.inline}>
						<code className={app.secret}>{command}</code>
						{button(command, t("Command"))}
					</dd>
				</div>
				<div>
					<dt className={app.rowName}>{t("Other programs")}</dt>
					<dd className={app.muted}>{t("Any that connects to MCP servers over HTTP and signs in with OAuth, such as Cursor or VS Code.")}</dd>
				</div>
			</dl>
		</Panel>
	);
}

/** Its name, projects and access; a new one gets an invite next. */
function AssistantDialog({
	assistant,
	onClose,
	onSaved,
}: {
	assistant: Assistant | null;
	onClose: () => void;
	onSaved: (result: {assistant: Assistant; code?: string}) => Promise<void>;
}) {
	const ws = useWorkspace();
	const id = useId();
	const {projects} = ws;
	const [name, setName] = useState(assistant?.name ?? "ChatGPT");
	const [chosen, setChosen] = useState(assistant ? projects.filter(project => assistant.projects.includes(project.id)).map(project => project.id) : projects.length === 1 ? [projects[0].id] : []);
	const [readOnly, setReadOnly] = useState(assistant?.readOnly ?? false);
	const [busy, setBusy] = useState(false);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		try {
			const input = {name: name.trim(), projectIds: chosen, readOnly};
			await onSaved(assistant ? await api.saveAssistant(ws.slug, assistant.id, input) : await api.createAssistant(ws.slug, input));
		} catch (cause) {
			failed(cause, t("Could not save. Try again."));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<form className={own.dialogForm} onSubmit={event => void submit(event)}>
					<DialogHeader>
						<DialogTitle>{assistant ? assistant.name : t("Invite an assistant")}</DialogTitle>
						<DialogDescription>{t("It sees only the projects you choose, and what it writes appears under this name.")}</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={`${id}-name`}>{t("Name")}</FieldLabel>
						<Input id={`${id}-name`} value={name} maxLength={80} required onChange={event => setName(event.target.value)} />
					</Field>
					<AssistantAccess projects={ws.projects} chosen={chosen} onChosen={setChosen} readOnly={readOnly} onReadOnly={setReadOnly} />
					<DialogFooter>
						<Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("Cancel")}</Button>
						<Button type="submit" disabled={busy || !name.trim() || !chosen.length} aria-busy={busy || undefined}>
							{assistant ? t("Save") : t("Make an invite")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** The invite is shown once: in a prompt for an assistant that starts from nothing, or by itself. */
function InviteDialog({invited: {assistant, code}, script, onClose}: {invited: Invited; script: string | null; onClose: () => void}) {
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Invite for {name}", {name: assistant.name})}</DialogTitle>
					<DialogDescription>
						{script
							? t("Send the prompt to your assistant: it says how to install the app and connect, with this invite in it. If the assistant has the app already and asks for an invite, send only the invite.")
							: t("Send the invite to your assistant when it asks for one.")}
					</DialogDescription>
				</DialogHeader>
				<Field>
					<FieldLabel>{t("Invite")}</FieldLabel>
					<code className={app.secret}>{code}</code>
					<FieldDescription>{t("Works once, for an hour. After this window closes, no one can see it again, but you can always make a new one.")}</FieldDescription>
				</Field>
				<DialogFooter>
					<Button type="button" variant={script ? "outline" : "default"} onClick={() => void copy(code, t("Invite"))}>
						<CopyIcon aria-hidden="true" strokeWidth={1.5} />
						{t("Copy invite")}
					</Button>
					{script ? <CopyPrompt script={script} invite={code} /> : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

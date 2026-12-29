"use client";

import {useEffect, useId, useState, type FormEvent} from "react";
import {Alert, AlertDescription, AlertTitle} from "@jourloy/00/ui/alert";
import {Button} from "@jourloy/00/cast/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Spinner} from "@jourloy/00/ui/spinner";
import {SelectBox} from "@jourloy/00/cast/select";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {sheet} from "@jourloy/00/cast/figures";
import {api, errorText, type ConnectorRequest, type Project} from "@/lib/api";
import {t} from "@/lib/language";
import {AssistantAccess} from "./assistant-access";
import {ProductMark} from "./icons";
import {NameForm, WorkspaceForm} from "./onboarding";
import {useSession} from "./session";
import own from "./settings.module.css";
import panel from "./panel.module.css";

type Asked = Exclude<ConnectorRequest, {redirect: string}>;

/**
 * Claude, ChatGPT and other clients of the connector send a person here to sign in. The owner chooses a workspace, projects and
 * access; a one-time code goes back to the client, which trades it for its tokens.
 */
export function AuthorizePage() {
	const {me} = useSession();
	const [request, setRequest] = useState("");
	const [asked, setAsked] = useState<Asked | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [named, setNamed] = useState(Boolean(me.user.name.trim()));
	const [picked, setPicked] = useState("");
	const [done, setDone] = useState(false);

	useEffect(() => {
		// As the client has written it: the API checks the same words again when the person allows it.
		const query = window.location.search.slice(1);
		let current = true;
		api.connectorRequest(query).then(
			result => {
				if (!current) return;
				if ("redirect" in result) return window.location.replace(result.redirect);
				setRequest(query);
				setAsked(result);
			},
			cause => current && setError(errorText(cause, t("The server did not respond. Try again."))),
		);
		return () => {
			current = false;
		};
	}, []);

	const owned = me.workspaces.filter(workspace => workspace.role === "owner");
	const before = asked?.before.find(item => owned.some(workspace => workspace.slug === item.workspace));
	const slug = picked || before?.workspace || owned[0]?.slug;
	const name = asked?.client.name || t("An assistant");

	return (
		<AtmosphereCast><main className={panel.page}>
			<section {...sheet} className={panel.card} aria-labelledby="authorize-title">
				<ProductMark size={48} />
				{error ? (
					<>
						<h1 id="authorize-title" className={panel.title}>{t("The assistant cannot connect")}</h1>
						<p className={panel.lead}>{error}</p>
					</>
				) : !asked ? (
					<p id="authorize-title" className={panel.status} role="status">
						<Spinner aria-hidden="true" /> {t("Loading")}
					</p>
				) : done ? (
					<>
						<h1 id="authorize-title" className={panel.title}>{t("{name} is connected", {name})}</h1>
						<p className={panel.lead}>{t("Go back to it: you can close this tab. Its access is in the settings of the workspace, on the Assistants page.")}</p>
					</>
				) : !named ? (
					<>
						<h1 id="authorize-title" className={panel.title}>{t("What is your name?")}</h1>
						<NameForm onDone={() => setNamed(true)} />
					</>
				) : !slug ? (
					<>
						<h1 id="authorize-title" className={panel.title}>{t("New workspace")}</h1>
						<p className={panel.lead}>{t("Only a workspace owner can connect an assistant. Create your own workspace or ask the owner to connect it.")}</p>
						<WorkspaceForm onCreated={setPicked} />
					</>
				) : (
					<>
						<h1 id="authorize-title" className={panel.title}>{t("Connect {name}?", {name})}</h1>
						<p className={panel.lead}>
							{asked.client.host
								? t("You are signed in as {person}. The access goes to {host}: allow it only if you have just begun to connect an assistant there.", {person: me.user.name, host: asked.client.host})
								: t("You are signed in as {person}. The access goes to a program on this computer: allow it only if you have just begun to connect it.", {person: me.user.name})}
						</p>
						<Choice key={slug} asked={asked} request={request} slug={slug} workspaces={owned} onPicked={setPicked} onDone={() => setDone(true)} />
					</>
				)}
			</section>
		</main></AtmosphereCast>
	);
}

/** What the assistant gets in one workspace. */
function Choice({
	asked,
	request,
	slug,
	workspaces,
	onPicked,
	onDone,
}: {
	asked: Asked;
	request: string;
	slug: string;
	workspaces: {slug: string; name: string}[];
	onPicked: (slug: string) => void;
	onDone: () => void;
}) {
	const id = useId();
	const before = asked.before.find(item => item.workspace === slug);
	const [projects, setProjects] = useState<Project[] | null>(null);
	const [chosen, setChosen] = useState<string[]>(before?.projectIds ?? []);
	const [name, setName] = useState(before?.name ?? (asked.client.name || "Assistant"));
	const [readOnly, setReadOnly] = useState(asked.readOnly || (before?.readOnly ?? false));
	/** The name of the first project, when there is none to choose. */
	const [first, setFirst] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let current = true;
		api.bootstrap(slug).then(
			result => {
				if (!current) return;
				setProjects(result.projects);
				if (result.projects.length === 1) setChosen([result.projects[0].id]);
			},
			cause => current && setError(errorText(cause, t("The server did not respond. Try again."))),
		);
		return () => {
			current = false;
		};
	}, [slug]);

	const allow = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			let projectIds = chosen;
			if (projects && !projects.length) {
				const {project} = await api.createProject(slug, {name: first.trim()});
				// Kept in case the next step fails: the project is there already.
				setProjects([project]);
				projectIds = [project.id];
				setChosen(projectIds);
			}
			const {redirect} = await api.allowConnector({request, workspace: slug, name: name.trim(), projectIds, readOnly});
			// A program on the computer takes its answer and leaves the page where it is.
			onDone();
			window.location.replace(redirect);
		} catch (cause) {
			setError(errorText(cause, t("The server did not respond. Try again.")));
			setBusy(false);
		}
	};
	const ready = projects && name.trim() && (projects.length ? chosen.length : first.trim());

	return (
		<form className={own.dialogForm} onSubmit={event => void allow(event)}>
			{workspaces.length > 1 ? (
				<Field>
					<FieldLabel htmlFor={`${id}-workspace`}>{t("Workspace")}</FieldLabel>
					<SelectBox
						id={`${id}-workspace`}
						value={slug}
						disabled={busy}
						onChange={onPicked}
						options={workspaces.map(workspace => ({value: workspace.slug, label: workspace.name}))}
					/>
				</Field>
			) : null}
			<Field>
				<FieldLabel htmlFor={`${id}-name`}>{t("Name in Domovoi")}</FieldLabel>
				<Input id={`${id}-name`} value={name} maxLength={80} required disabled={busy} onChange={event => setName(event.target.value)} />
			</Field>
			{projects === null ? (
				error ? null : (
					<p className={panel.status} role="status">
						<Spinner aria-hidden="true" /> {t("Loading")}
					</p>
				)
			) : (
				<>
					{projects.length ? null : (
						<Field>
							<FieldLabel htmlFor={`${id}-project`}>{t("Name of your first project")}</FieldLabel>
							<Input id={`${id}-project`} value={first} maxLength={80} required disabled={busy} onChange={event => setFirst(event.target.value)} />
						</Field>
					)}
					<AssistantAccess
						projects={projects}
						chosen={chosen}
						onChosen={setChosen}
						readOnly={readOnly}
						onReadOnly={asked.readOnly ? undefined : setReadOnly}
						disabled={busy}
					/>
				</>
			)}
			{error ? (
				<Alert variant="destructive">
					<AlertTitle>{t("The assistant is not connected")}</AlertTitle>
					<AlertDescription>{error}</AlertDescription>
				</Alert>
			) : null}
			<Button type="submit" disabled={busy || !ready} aria-busy={busy || undefined}>
				{t("Allow")}
			</Button>
			<Button type="button" variant="ghost" disabled={busy} onClick={() => window.location.replace(asked.back)}>
				{t("Cancel")}
			</Button>
		</form>
	);
}

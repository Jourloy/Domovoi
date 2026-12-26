"use client";

import {useSearchParams} from "next/navigation";
import {useId, useState} from "react";
import {Alert, AlertDescription, AlertTitle} from "@jourloy/00/ui/alert";
import {Button} from "@/components/cast/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {sheet} from "@/components/cast/figures";
import {api, errorText} from "@/lib/api";
import {perLanguage, t} from "@/lib/language";
import {connectRequest} from "@/lib/routes";
import {ProductMark} from "./icons";
import {NameForm, WorkspaceForm} from "./onboarding";
import {useSession} from "./session";
import panel from "./panel.module.css";

const names = perLanguage(locale => new Intl.ListFormat(locale, {type: "conjunction"}));

/**
 * The tray app opens this page in the browser to sign in. The owner picks a workspace and confirms;
 * a one-time code goes back to the app on this computer, which trades it for the agents' keys.
 */
export function ConnectPage() {
	const {me} = useSession();
	const params = useSearchParams();
	const id = useId();
	const request = connectRequest(params);
	const owned = me.workspaces.filter(workspace => workspace.role === "owner");
	const [named, setNamed] = useState(Boolean(me.user.name.trim()));
	const [picked, setPicked] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const slug = picked || owned[0]?.slug;

	const connect = async () => {
		if (!request || !slug) return;
		setBusy(true);
		setError(null);
		try {
			const {code} = await api.createConnection(slug, {agents: request.agents, challenge: request.challenge});
			window.location.replace(request.callback({code}));
		} catch (cause) {
			setError(errorText(cause, t("The server did not respond. Try again.")));
			setBusy(false);
		}
	};

	return (
		<AtmosphereCast><main className={panel.page}>
			<section {...sheet} className={panel.card} aria-labelledby="connect-title">
				<ProductMark size={48} />
				{params.has("done") ? (
					<>
						<h1 id="connect-title" className={panel.title}>
							{t("The app is connected")}
						</h1>
						<p className={panel.lead}>{t("You can close this tab. Continue the setup in the Domovoi window.")}</p>
					</>
				) : !request ? (
					<>
						<h1 id="connect-title" className={panel.title}>
							{t("Start signing in from the app")}
						</h1>
						<p className={panel.lead}>
							{t("This link has no app details. Open Domovoi on your computer and click Sign in with browser.")}
						</p>
					</>
				) : !named ? (
					<>
						<h1 id="connect-title" className={panel.title}>
							{t("What is your name?")}
						</h1>
						<NameForm onDone={() => setNamed(true)} />
					</>
				) : !slug ? (
					<>
						<h1 id="connect-title" className={panel.title}>
							{t("New workspace")}
						</h1>
						<p className={panel.lead}>
							{t("Only a workspace owner can connect the app. Create your own workspace or ask the owner to sign in to the app.")}
						</p>
						<WorkspaceForm onCreated={setPicked} />
					</>
				) : (
					<>
						<h1 id="connect-title" className={panel.title}>
							{t("Connect the Domovoi app?")}
						</h1>
						<p className={panel.lead}>
							{t("You are signed in as {name}. The app on this computer will get keys for the agent {names}. It will be able to read and change issues and comment on their behalf. An agent that does not exist yet will appear in the settings.|You are signed in as {name}. The app on this computer will get keys for the agents {names}. It will be able to read and change issues and comment on their behalf. An agent that does not exist yet will appear in the settings.", {n: request.agents.length, name: me.user.name, names: names().format(request.agents)})}
						</p>
						<Field>
							<FieldLabel htmlFor={id}>{t("Workspace")}</FieldLabel>
							<NativeSelect id={id} value={slug} disabled={busy} onChange={event => setPicked(event.target.value)}>
								{owned.map(workspace => (
									<NativeSelectOption key={workspace.id} value={workspace.slug}>
										{workspace.name}
									</NativeSelectOption>
								))}
							</NativeSelect>
						</Field>
						{error ? (
							<Alert variant="destructive">
								<AlertTitle>{t("The app is not connected")}</AlertTitle>
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						) : null}
						<Button disabled={busy} aria-busy={busy || undefined} onClick={() => void connect()}>
							{t("Connect")}
						</Button>
						<Button
							variant="ghost"
							disabled={busy}
							onClick={() => window.location.replace(request.callback({error: "cancelled"}))}
						>
							{t("Cancel")}
						</Button>
					</>
				)}
			</section>
		</main></AtmosphereCast>
	);
}

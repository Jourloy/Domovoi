"use client";

import {useSearchParams} from "next/navigation";
import {useId, useState} from "react";
import {Alert, AlertDescription, AlertTitle} from "@jourloy/00/ui/alert";
import {Button} from "@jourloy/00/ui/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {api, errorText} from "@/lib/api";
import {connectRequest} from "@/lib/routes";
import {ProductMark} from "./icons";
import {NameForm, WorkspaceForm} from "./onboarding";
import {useSession} from "./session";
import panel from "./panel.module.css";

const names = new Intl.ListFormat("en", {type: "conjunction"});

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
			setError(errorText(cause, "The server did not respond. Try again."));
			setBusy(false);
		}
	};

	return (
		<main className={panel.page}>
			<section className={panel.card} aria-labelledby="connect-title">
				<ProductMark size={48} />
				{params.has("done") ? (
					<>
						<h1 id="connect-title" className={panel.title}>
							The app is connected
						</h1>
						<p className={panel.lead}>You can close this tab. Continue the setup in the Domovoi window.</p>
					</>
				) : !request ? (
					<>
						<h1 id="connect-title" className={panel.title}>
							Start signing in from the app
						</h1>
						<p className={panel.lead}>
							This link has no app details. Open Domovoi on your computer and click Sign in with browser.
						</p>
					</>
				) : !named ? (
					<>
						<h1 id="connect-title" className={panel.title}>
							What is your name?
						</h1>
						<NameForm onDone={() => setNamed(true)} />
					</>
				) : !slug ? (
					<>
						<h1 id="connect-title" className={panel.title}>
							New workspace
						</h1>
						<p className={panel.lead}>
							Only a workspace owner can connect the app. Create your own workspace or ask the owner to sign in to the app.
						</p>
						<WorkspaceForm onCreated={setPicked} />
					</>
				) : (
					<>
						<h1 id="connect-title" className={panel.title}>
							Connect the Domovoi app?
						</h1>
						<p className={panel.lead}>
							You are signed in as {me.user.name}. The app on this computer will get keys for{" "}
							{request.agents.length === 1 ? "the agent" : "the agents"} {names.format(request.agents)}. It will be able to
							read and change issues and comment on their behalf. An agent that does not exist yet will appear in
							the settings.
						</p>
						<Field>
							<FieldLabel htmlFor={id}>Workspace</FieldLabel>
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
								<AlertTitle>The app is not connected</AlertTitle>
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						) : null}
						<Button disabled={busy} aria-busy={busy || undefined} onClick={() => void connect()}>
							Connect
						</Button>
						<Button
							variant="ghost"
							disabled={busy}
							onClick={() => window.location.replace(request.callback({error: "cancelled"}))}
						>
							Cancel
						</Button>
					</>
				)}
			</section>
		</main>
	);
}

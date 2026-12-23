"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect, useRef, useState, type ReactNode} from "react";
import {Button} from "@jourloy/00/ui/button";
import {api, errorText, refreshSession, type LoginService, type ServiceInvite} from "@/lib/api";
import styles from "@/components/app.module.css";

type Invited = {access: string; keep: ReactNode};

// Meshy has no invitations: its sign-in returns through the owner's Domovoi app (see the API's MESHY_REDIRECT_URI).
const providers: Record<LoginService, {name: string; title: string; forbidden?: string}> & {tripo: {invite: Invited}} = {
	tripo: {
		name: "Tripo",
		title: "Tripo Studio",
		forbidden: "Tripo rejected the sign-in. Allow cookies in the browser and sign in again in one tab.",
		invite: {
			access:
				"The workspace owner will be able to let agents view, download, upload, create, and change " +
				"models in your account, and check tasks. Paid operations spend your Tripo credits.",
			keep: (
				<>
					Access stays after you close this tab. You can revoke it in Tripo under{" "}
					<a href="https://auth.tripo3d.ai/oauth/apps?locale=en" target="_blank" rel="noreferrer">Authorized apps</a>.
				</>
			),
		},
	},
	meshy: {name: "Meshy", title: "Meshy"},
};

/** The page the provider returns to after sign-in, for the owner or for an invited account holder. */
export function LoginCallback({service}: {service: LoginService}) {
	const {name, title, forbidden} = providers[service];
	const router = useRouter();
	const started = useRef(false);
	const [error, setError] = useState("");
	const [back, setBack] = useState("");
	const [connected, setConnected] = useState(false);
	useEffect(() => {
		if (started.current) return;
		started.current = true;
		const params = new URLSearchParams(location.search);
		history.replaceState(history.state, "", location.pathname);
		const state = params.get("state");
		const code = params.get("code");
		const key = `domovoi:${service}:${state}`;
		const guestKey = `domovoi:${service}-guest:${state}`;
		const slug = state && sessionStorage.getItem(key);
		const proof = state && sessionStorage.getItem(guestKey);
		sessionStorage.removeItem(key);
		sessionStorage.removeItem(guestKey);
		if (!state || (!slug && !proof)) {
			setError("Could not verify the sign-in. Start connecting again and finish in the same tab.");
			return;
		}
		const path = slug ? "/w/" + encodeURIComponent(slug) + "/settings?tab=services" : "";
		setBack(path);
		if (!code || params.has("error")) {
			const message = forbidden && params.get("error") === "request_forbidden" ? forbidden : "Connection canceled.";
			setError(proof ? message + " Ask for a new link." : message);
			return;
		}
		if (proof) {
			api.loginGuestConnect(service, proof, state, code)
				.then(() => setConnected(true))
				.catch(cause => setError(errorText(cause, `Could not connect ${name}. Ask for a new link.`)));
		} else if (slug) {
			refreshSession()
				.then(() => api.loginConnect(slug, service, state, code))
				.then(() => router.replace(path + "&setup=" + service))
				.catch(cause => setError(errorText(cause, `Could not connect ${name}.`)));
		}
	}, [router, service, name, forbidden]);
	return (
		<main className={styles.center}>
			<section className={styles.form}>
				<h1 className={styles.h2}>{title}</h1>
				{error ? (
					<>
						<p role="alert">{error}</p>
						{back && <Link href={back}>Back to Domovoi</Link>}
					</>
				) : connected ? (
					<p role="status">
						Account connected. Ask the workspace owner to refresh the list of services,
						set limits, and choose agents.
						You can close this tab.
					</p>
				) : (
					<p role="status">Connecting {name}…</p>
				)}
			</section>
		</main>
	);
}

/** The page an invited account holder opens to sign in for the workspace. */
export function LoginInvite({service}: {service: "tripo"}) {
	const {name, invite: {access, keep}} = providers[service];
	const token = useRef("");
	const [info, setInfo] = useState<ServiceInvite | null>(null);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		if (token.current) return;
		token.current = location.hash.slice(1);
		history.replaceState(history.state, "", location.pathname);
		if (!token.current) {
			setError("Open the full link from the invite.");
			return;
		}
		api.loginPreview(service, token.current)
			.then(setInfo)
			.catch(cause => setError(errorText(cause, "Could not check the invite. Open the link again.")));
	}, [service]);

	const connect = async () => {
		setBusy(true);
		try {
			const {url, state, proof} = await api.loginGuestStart(service, token.current);
			sessionStorage.setItem(`domovoi:${service}-guest:${state}`, proof);
			window.location.assign(url);
		} catch (cause) {
			setError(errorText(cause, `Could not open ${name}. Ask for a new link.`));
		}
	};

	return (
		<main className={styles.center}>
			<title>{`${name} invite · Domovoi`}</title>
			<section className={styles.form}>
				<h1 className={styles.h2}>Connect your {name} account</h1>
				{error ? (
					<p role="alert">{error}</p>
				) : info ? (
					<>
						<p className={styles.rowName}>
							Domovoi workspace: <strong>{info.name}</strong> ({info.slug}).
							{info.owner && <> Invited by {info.owner}.</>}
						</p>
						<p>{access}</p>
						<p className={styles.muted}>
							{keep} If you agree, sign in to {name} and confirm access in this tab.
						</p>
						<div>
							<Button disabled={busy} onClick={() => void connect()}>Sign in to {name}</Button>
						</div>
					</>
				) : (
					<p role="status">Checking the invite…</p>
				)}
			</section>
		</main>
	);
}

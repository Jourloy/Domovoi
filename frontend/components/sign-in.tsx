"use client";

import {useSearchParams} from "next/navigation";
import {useEffect, useRef, useState} from "react";
import {Alert, AlertDescription, AlertTitle} from "@jourloy/00/ui/alert";
import {Button} from "@/components/cast/button";
import {Spinner} from "@jourloy/00/ui/spinner";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {Link, useRouter} from "@/components/navigation";
import {api, refreshSession} from "@/lib/api";
import {t} from "@/lib/language";
import {homePath, inviteOf, safeNext} from "@/lib/routes";
import {ProductMark} from "./icons";
import {usePause} from "./landing-motion";
import {LanguageMenu} from "./language-menu";
import {PasswordSignIn} from "./password-sign-in";
import {SignInScene} from "./sign-in-scene";
import {ThemeMenu} from "./theme-menu";
import styles from "./sign-in.module.css";

type Provider = "google" | "apple" | "telegram";
const providers: {id: Provider; label: string}[] = [
	{id: "google", get label() { return t("Sign in with Google"); }},
	{id: "apple", get label() { return t("Sign in with Apple"); }},
	{id: "telegram", get label() { return t("Sign in with Telegram"); }},
];

const authErrors: Record<string, string> = {
	get cancelled() { return t("Sign-in was canceled. Choose how to sign in again."); },
	get provider_error() { return t("The sign-in service did not confirm the sign-in. Try again or choose another method."); },
	get registration_suspended() { return t("New accounts are closed for now."); },
	get profile_blocked() { return t("This account no longer has access to Domovoi."); },
	get method_disabled() { return t("This sign-in method is not available now. Choose another one."); },
	get expired() { return t("The sign-in link has expired. Start again."); },
};
const fallbackError = () => t("Could not sign in. Try again.");

/**
 * Sign-in with an email and a password (`own`), or on the hosted site through Google, Apple or Telegram: its sign-in
 * service brings the browser back here with a one-time `authCode`, which becomes a session. An open session goes straight
 * to the tracker.
 */
export function SignIn({projectCode, own}: {projectCode: string; own: boolean}) {
	const pause = usePause();
	const router = useRouter();
	const params = useSearchParams();
	const code = params.get("authCode");
	const next = safeNext(params.get("next"));
	const [phase, setPhase] = useState<"checking" | "choose">("checking");
	const [error, setError] = useState<string | null>(() => {
		const reason = params.get("authError");
		return reason ? (authErrors[reason] ?? fallbackError()) : null;
	});
	const [methods, setMethods] = useState<Provider[] | null>(null);
	const started = useRef(false);
	const invite = inviteOf(next);

	useEffect(() => {
		if (started.current) return;
		started.current = true;
		const enter = async () => router.replace(homePath(await api.me(), next));
		void (async () => {
			if (code) {
				// The code is single-use: drop it from the address before anything else can reuse it.
				window.history.replaceState(null, "", next ? `/login?next=${encodeURIComponent(next)}` : "/login");
				try {
					await api.exchange(projectCode, code);
					await enter();
					return;
				} catch {
					setError(authErrors.expired);
				}
			} else if (!params.get("authError")) {
				try {
					await refreshSession();
					await enter();
					return;
				} catch {
					// No session yet: show the options.
				}
			}
			setPhase("choose");
		})();
	}, [code, next, params, projectCode, router]);

	useEffect(() => {
		if (phase !== "choose" || own) return;
		let alive = true;
		fetch(`/api/v1/auth/projects/${encodeURIComponent(projectCode)}/methods`, {cache: "no-store"})
			.then(response => (response.ok ? response.json() : Promise.reject(new Error("methods"))))
			.then((body: {methods?: string[]}) => {
				if (alive) setMethods(providers.map(p => p.id).filter(id => body.methods?.includes(id)));
			})
			.catch(() => {
				// Unknown: offer every provider, Auth answers for a disabled one itself.
				if (alive) setMethods(providers.map(p => p.id));
			});
		return () => {
			alive = false;
		};
	}, [phase, projectCode, own]);

	const startHref = (provider: Provider) =>
		`/auth/start/${provider}${next ? `?next=${encodeURIComponent(next)}` : ""}`;

	return (
		<AtmosphereCast ripple className={styles.page}>
			<div className={styles.side}>
				<header className={styles.header}>
					<Link href="/" className={styles.brand} aria-label={t("Domovoi, home page")}>
						<ProductMark size={32} />
						Domovoi
					</Link>
					<div className={styles.menus}>
						<LanguageMenu render={<Button variant="outline" size="icon" />} />
						<ThemeMenu render={<Button variant="outline" size="icon" />} />
						{pause.off ? null : (
							<Button variant="outline" size="icon" {...pause.props}>
								<pause.Icon size={18} aria-hidden="true" />
							</Button>
						)}
					</div>
				</header>
				<main className={styles.form}>
					<h1 className={styles.title}>
						{t("Sign in to")} Domovoi
					</h1>
					<p className={styles.lead}>
						{!own
							? t("Choose a service to sign in with. We create your account the first time. No password needed.")
							: invite
								? t("You are invited to a workspace. Sign in or create an account on this server.")
								: t("Accounts exist only on this server. To create one, open an invite link.")}
					</p>
					{error ? (
						<Alert variant="destructive">
							<AlertTitle>{t("Could not sign in")}</AlertTitle>
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					) : null}
					<div className={styles.actions}>
						{own && phase === "choose" ? (
							<PasswordSignIn invite={invite} onDone={async () => router.replace(homePath(await api.me(), next))} />
						) : phase === "checking" || methods === null ? (
							<p className={styles.status} role="status">
								<Spinner aria-hidden="true" /> {phase === "checking" ? t("Checking your session") : t("Loading sign-in methods")}
							</p>
						) : methods.length === 0 ? (
							<p className={styles.lead}>{t("Sign-in is temporarily unavailable. Try again later.")}</p>
						) : (
							providers
								.filter(provider => methods.includes(provider.id))
								.map((provider, index) => (
									<Button
										key={provider.id}
										variant={index === 0 ? "default" : "outline"}
										size="lg"
										className={styles.provider}
										nativeButton={false}
										render={<a href={startHref(provider.id)} />}
									>
										<ProviderMark provider={provider.id} />
										{provider.label}
									</Button>
								))
						)}
					</div>
				</main>
			</div>
			<SignInScene />
		</AtmosphereCast>
	);
}

const providerMarks: Record<Provider, string> = {
	google:
		"M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09zM12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23zM5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84zM12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z",
	apple:
		"M12.15 6.9c-.95 0-2.42-1.08-3.96-1.04-2.04.03-3.91 1.18-4.96 3.01-2.12 3.68-.55 9.1 1.52 12.09 1.01 1.46 2.21 3.09 3.79 3.04 1.52-.07 2.09-.99 3.94-.99 1.83 0 2.35.99 3.96.95 1.64-.03 2.68-1.48 3.68-2.95 1.15-1.69 1.63-3.33 1.66-3.42-.04-.01-3.18-1.22-3.22-4.86-.03-3.04 2.48-4.49 2.6-4.56-1.43-2.09-3.63-2.32-4.39-2.37-2-.16-3.68 1.09-4.62 1.09zM15.53 3.83c.84-1.01 1.4-2.43 1.24-3.83-1.2.05-2.66.8-3.53 1.82-.78.9-1.45 2.34-1.27 3.71 1.34.1 2.72-.69 3.56-1.7z",
	telegram:
		"M21.9 3.6 2.9 11c-1.2.5-1.2 1.2-.2 1.5l4.8 1.5 1.9 5.8c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.2-1.6zM8.6 13.6l9.8-6.2c.5-.3.9-.1.5.2l-8 7.2-.3 3.3z",
};

/** The services' own marks in the colour of the text, so the buttons stay in the palette of 00. */
function ProviderMark({provider}: {provider: Provider}) {
	return (
		<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" fillRule="evenodd" aria-hidden="true">
			<path d={providerMarks[provider]} />
		</svg>
	);
}

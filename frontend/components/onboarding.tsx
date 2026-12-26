"use client";

import {useSearchParams} from "next/navigation";
import {useEffect, useId, useState, type FormEvent} from "react";
import {Alert, AlertDescription, AlertTitle} from "@jourloy/00/ui/alert";
import {Button} from "@/components/cast/button";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Spinner} from "@jourloy/00/ui/spinner";
import {AtmosphereCast} from "@jourloy/00/components/AtmosphereCast";
import {sheet} from "@/components/cast/figures";
import {Link, useRouter} from "@/components/navigation";
import {ApiError, api, errorText} from "@/lib/api";
import {ISSUE_KEY_PATTERN, SLUG_PATTERN, formatDateTime, issueKeyFrom, slugify} from "@/lib/format";
import {t} from "@/lib/language";
import {ProductMark} from "./icons";
import {useSession} from "./session";
import styles from "./app.module.css";
import panel from "./panel.module.css";

/** Google, Apple and Telegram give no name to Domovoi: the person writes the one teammates will see. */
export function NameForm({onDone}: {onDone: () => void}) {
	const {reloadMe} = useSession();
	const id = useId();
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) {
			setError(t("Enter your name."));
			return;
		}
		setBusy(true);
		setError(null);
		try {
			await api.rename(name.trim());
			await reloadMe();
			onDone();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the name. Try again.")));
			setBusy(false);
		}
	};

	return (
		<form className={styles.form} onSubmit={submit} noValidate>
			<Field data-invalid={error ? true : undefined}>
				<FieldLabel htmlFor={id}>{t("Name")}</FieldLabel>
				<Input
					id={id}
					value={name}
					maxLength={80}
					autoComplete="name"
					autoFocus
					aria-invalid={error ? true : undefined}
					onChange={event => setName(event.target.value)}
				/>
				<FieldDescription>{t("Workspace members see it in issues and comments.")}</FieldDescription>
				{error ? <FieldError>{error}</FieldError> : null}
			</Field>
			<Button type="submit" disabled={busy} aria-busy={busy || undefined}>
				{t("Continue")}
			</Button>
		</form>
	);
}

export function WorkspaceForm({onCreated}: {onCreated: (slug: string) => void}) {
	const {reloadMe} = useSession();
	const ids = {name: useId(), slug: useId(), key: useId()};
	const [name, setName] = useState("");
	const [slug, setSlug] = useState("");
	const [slugTouched, setSlugTouched] = useState(false);
	const [issueKey, setIssueKey] = useState("");
	const [keyTouched, setKeyTouched] = useState(false);
	const [busy, setBusy] = useState(false);
	const [errors, setErrors] = useState<Partial<Record<"name" | "slug" | "key" | "form", string>>>({});

	const address = slugTouched ? slug : slugify(name);
	const key = keyTouched ? issueKey : name.trim() ? issueKeyFrom(name) : "";

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const next: typeof errors = {};
		if (!name.trim()) next.name = t("Enter the workspace name.");
		if (!SLUG_PATTERN.test(address)) next.slug = t("From 3 to 40 characters: Latin letters, digits and hyphens.");
		if (!ISSUE_KEY_PATTERN.test(key)) next.key = t("From 2 to 7 characters: capital Latin letters and digits, starting with a letter.");
		setErrors(next);
		if (Object.keys(next).length) return;
		setBusy(true);
		try {
			const {workspace} = await api.createWorkspace({name: name.trim(), slug: address, key});
			await reloadMe();
			onCreated(workspace.slug);
		} catch (cause) {
			setErrors({
				form:
					cause instanceof ApiError && cause.status === 409
						? t("This address is taken. Choose another one.")
						: errorText(cause, t("Could not create the workspace. Try again.")),
			});
			setBusy(false);
		}
	};

	return (
		<form className={styles.form} onSubmit={submit} noValidate>
			<Field data-invalid={errors.name ? true : undefined}>
				<FieldLabel htmlFor={ids.name}>{t("Workspace name")}</FieldLabel>
				<Input
					id={ids.name}
					value={name}
					maxLength={80}
					placeholder={t("For example, North Studio")}
					aria-invalid={errors.name ? true : undefined}
					onChange={event => setName(event.target.value)}
				/>
				{errors.name ? <FieldError>{errors.name}</FieldError> : null}
			</Field>
			<Field data-invalid={errors.slug ? true : undefined}>
				<FieldLabel htmlFor={ids.slug}>{t("Address")}</FieldLabel>
				<Input
					id={ids.slug}
					value={address}
					maxLength={40}
					spellCheck={false}
					autoCapitalize="none"
					aria-invalid={errors.slug ? true : undefined}
					onChange={event => {
						setSlugTouched(true);
						setSlug(event.target.value.toLowerCase());
					}}
				/>
				<FieldDescription>{t("The workspace will open at /w/{address}.", {address: address || t("address")})}</FieldDescription>
				{errors.slug ? <FieldError>{errors.slug}</FieldError> : null}
			</Field>
			<Field data-invalid={errors.key ? true : undefined}>
				<FieldLabel htmlFor={ids.key}>{t("Issue key")}</FieldLabel>
				<Input
					id={ids.key}
					value={key}
					maxLength={7}
					spellCheck={false}
					autoCapitalize="characters"
					aria-invalid={errors.key ? true : undefined}
					onChange={event => {
						setKeyTouched(true);
						setIssueKey(event.target.value.toUpperCase());
					}}
				/>
				<FieldDescription>
					{t("Issue numbers start with it: {key}-1, {key}-2. The key cannot be changed later.", {key: key || "KEY"})}
				</FieldDescription>
				{errors.key ? <FieldError>{errors.key}</FieldError> : null}
			</Field>
			{errors.form ? (
				<Alert variant="destructive">
					<AlertTitle>{t("The workspace was not created")}</AlertTitle>
					<AlertDescription>{errors.form}</AlertDescription>
				</Alert>
			) : null}
			<Button type="submit" disabled={busy} aria-busy={busy || undefined}>
				{t("Create workspace")}
			</Button>
		</form>
	);
}

/** The first steps after sign-in: a name, then a workspace of one's own or one of the existing ones. */
export function OnboardingPage() {
	const router = useRouter();
	const {me, signOut} = useSession();
	const params = useSearchParams();
	const [named, setNamed] = useState(Boolean(me.user.name.trim()));
	const creating = params.get("new") === "1" || me.workspaces.length === 0;

	return (
		<AtmosphereCast><main className={panel.page}>
			<section {...sheet} className={panel.card} aria-labelledby="onboarding-title">
				<ProductMark size={48} />
				{!named ? (
					<>
						<h1 id="onboarding-title" className={panel.title}>
							{t("What is your name?")}
						</h1>
						<NameForm onDone={() => setNamed(true)} />
					</>
				) : creating ? (
					<>
						<h1 id="onboarding-title" className={panel.title}>
							{t("New workspace")}
						</h1>
						<p className={panel.lead}>
							{t("Projects and issues live in a workspace. You can invite members and agents after you create it.")}
						</p>
						<WorkspaceForm onCreated={slug => router.replace(`/w/${slug}`)} />
						{me.workspaces.length ? (
							<Button variant="ghost" nativeButton={false} render={<Link href="/onboarding" />}>
								{t("Back to my workspaces")}
							</Button>
						) : null}
					</>
				) : (
					<>
						<h1 id="onboarding-title" className={panel.title}>
							{t("Workspaces")}
						</h1>
						<ul className={styles.rows}>
							{me.workspaces.map(workspace => (
								<li key={workspace.id} className={styles.rowItem}>
									<span className={styles.rowMain}>
										<Link className={styles.rowName} href={`/w/${workspace.slug}`}>
											{workspace.name}
										</Link>
									</span>
									<span className={styles.muted}>{workspace.role === "owner" ? t("owner") : t("member")}</span>
								</li>
							))}
						</ul>
						<Button variant="outline" nativeButton={false} render={<Link href="/onboarding?new=1" />}>
							{t("Create workspace")}
						</Button>
					</>
				)}
				<Button variant="ghost" onClick={() => void signOut()}>
					{t("Sign out of Domovoi")}
				</Button>
			</section>
		</main></AtmosphereCast>
	);
}

type InviteState =
	| {phase: "loading"}
	| {phase: "missing"}
	| {phase: "failed"}
	| {phase: "ready"; workspace: {slug: string; name: string}; expiresAt: string};

/** An invitation link: the person names themself if needed and joins the workspace. */
export function InvitePage({token}: {token: string}) {
	const router = useRouter();
	const {me, reloadMe} = useSession();
	const [state, setState] = useState<InviteState>({phase: "loading"});
	const [named, setNamed] = useState(Boolean(me.user.name.trim()));
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let alive = true;
		api
			.invite(token)
			.then(result => alive && setState({phase: "ready", ...result}))
			.catch(cause => alive && setState({phase: cause instanceof ApiError && cause.status === 404 ? "missing" : "failed"}));
		return () => {
			alive = false;
		};
	}, [token]);

	const member = state.phase === "ready" && me.workspaces.some(item => item.slug === state.workspace.slug);

	const accept = async () => {
		setBusy(true);
		setError(null);
		try {
			const {workspace} = await api.acceptInvite(token);
			await reloadMe();
			router.replace(`/w/${workspace.slug}`);
		} catch (cause) {
			setError(errorText(cause, t("Could not accept the invite. Try again.")));
			setBusy(false);
		}
	};

	return (
		<AtmosphereCast><main className={panel.page}>
			<section {...sheet} className={panel.card} aria-labelledby="invite-title">
				<ProductMark size={48} />
				{state.phase === "loading" ? (
					<p className={panel.status} role="status">
						<Spinner aria-hidden="true" />{" "}{t("Checking the invite")}
					</p>
				) : state.phase !== "ready" ? (
					<>
						<h1 id="invite-title" className={panel.title}>
							{state.phase === "missing" ? t("The invite is not valid") : t("Could not open the invite")}
						</h1>
						<p className={panel.lead}>
							{state.phase === "missing"
								? t("The link has expired or was revoked. Ask the workspace owner to send a new one.")
								: t("The server did not respond. Refresh the page a little later.")}
						</p>
						<Button variant="outline" nativeButton={false} render={<Link href="/onboarding" />}>
							{t("Back to my workspaces")}
						</Button>
					</>
				) : !named ? (
					<>
						<h1 id="invite-title" className={panel.title}>
							{t("What is your name?")}
						</h1>
						<p className={panel.lead}>{t("Before you join “{name}”, enter the name its members will see.", {name: state.workspace.name})}</p>
						<NameForm onDone={() => setNamed(true)} />
					</>
				) : (
					<>
						<h1 id="invite-title" className={panel.title}>
							{t("Invite to “{name}”", {name: state.workspace.name})}
						</h1>
						<p className={panel.lead}>
							{member
								? t("You are already a member of this workspace.")
								: t("You will join as {name}. The link works until {dateTime}.", {name: me.user.name, dateTime: formatDateTime(state.expiresAt)})}
						</p>
						{error ? (
							<Alert variant="destructive">
								<AlertTitle>{t("The invite was not accepted")}</AlertTitle>
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						) : null}
						{member ? (
							<Button nativeButton={false} render={<Link href={`/w/${state.workspace.slug}`} />}>
								{t("Open workspace")}
							</Button>
						) : (
							<Button disabled={busy} aria-busy={busy || undefined} onClick={() => void accept()}>
								{t("Join")}
							</Button>
						)}
					</>
				)}
			</section>
		</main></AtmosphereCast>
	);
}

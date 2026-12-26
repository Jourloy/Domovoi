"use client";

import {useId, useState, type FormEvent} from "react";
import {Alert, AlertDescription, AlertTitle} from "@jourloy/00/ui/alert";
import {Button} from "@/components/cast/button";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {ApiError, api, errorText} from "@/lib/api";
import {t} from "@/lib/language";
import styles from "./sign-in.module.css";

/** Sign-in on a server of one's own. `invite`: the person came by an invite and may make an account. */
export function PasswordSignIn({invite, onDone}: {invite: string | null; onDone: () => Promise<void>}) {
	const id = useId();
	const [creating, setCreating] = useState(invite !== null);
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		setError(null);
		try {
			if (creating && invite) await api.register(email, password, invite);
			else await api.login(email, password);
			await onDone();
		} catch (cause) {
			setError(
				cause instanceof ApiError && cause.status === 429
					? t("Too many attempts. Wait 15 minutes and try again.")
					: errorText(cause, t("The server did not respond. Try again.")),
			);
			setBusy(false);
		}
	};

	return (
		<form className={styles.actions} onSubmit={event => void submit(event)}>
			{error ? (
				<Alert variant="destructive">
					<AlertTitle>{creating ? t("Account not created") : t("Could not sign in")}</AlertTitle>
					<AlertDescription>{error}</AlertDescription>
				</Alert>
			) : null}
			<Field>
				<FieldLabel htmlFor={`${id}-email`}>{t("Email")}</FieldLabel>
				<Input
					id={`${id}-email`}
					type="email"
					autoComplete="username"
					required
					value={email}
					onChange={event => setEmail(event.target.value)}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-password`}>{t("Password")}</FieldLabel>
				<Input
					id={`${id}-password`}
					type="password"
					autoComplete={creating ? "new-password" : "current-password"}
					required
					minLength={creating ? 10 : undefined}
					maxLength={200}
					value={password}
					onChange={event => setPassword(event.target.value)}
				/>
				<FieldDescription>
					{creating ? t("At least 10 characters.") : t("Forgot your password? Ask the person who runs this server for a new one.")}
				</FieldDescription>
			</Field>
			<Button type="submit" size="lg" disabled={busy} aria-busy={busy || undefined}>
				{creating ? t("Create account") : t("Sign in")}
			</Button>
			{invite ? (
				<Button
					type="button"
					variant="ghost"
					onClick={() => {
						setCreating(!creating);
						setError(null);
					}}
				>
					{creating ? t("I already have an account") : t("Create account")}
				</Button>
			) : null}
		</form>
	);
}

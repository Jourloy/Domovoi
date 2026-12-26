"use client";

import {useId, useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {toast} from "@jourloy/00/ui/toast";
import {ApiError, api, errorText} from "@/lib/api";
import {t} from "@/lib/language";
import styles from "./app.module.css";

/** Only on a server of one's own: elsewhere people sign in without a password. */
export function PasswordSettings() {
	const id = useId();
	const [current, setCurrent] = useState("");
	const [password, setPassword] = useState("");
	const [busy, setBusy] = useState(false);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		try {
			await api.changePassword(current, password);
			setCurrent("");
			setPassword("");
			toast.add({title: t("Password changed")});
		} catch (cause) {
			const title =
				cause instanceof ApiError && cause.status === 429
					? t("Too many attempts. Wait 15 minutes and try again.")
					: errorText(cause, t("Could not change the password."));
			toast.add({title, type: "error"});
		} finally {
			setBusy(false);
		}
	};

	return (
		<section className={styles.stack} aria-labelledby="password-title">
			<h3 id="password-title" className={styles.h3}>
				{t("Password")}
			</h3>
			<form className={styles.form} onSubmit={event => void submit(event)}>
				<Field>
					<FieldLabel htmlFor={`${id}-current`}>{t("Current password")}</FieldLabel>
					<Input
						id={`${id}-current`}
						type="password"
						autoComplete="current-password"
						required
						value={current}
						onChange={event => setCurrent(event.target.value)}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-new`}>{t("New password")}</FieldLabel>
					<Input
						id={`${id}-new`}
						type="password"
						autoComplete="new-password"
						required
						minLength={10}
						maxLength={200}
						value={password}
						onChange={event => setPassword(event.target.value)}
					/>
					<FieldDescription>{t("At least 10 characters. You will have to sign in again in other browsers.")}</FieldDescription>
				</Field>
				<div>
					<Button type="submit" variant="outline" disabled={busy} aria-busy={busy || undefined}>
						{t("Change password")}
					</Button>
				</div>
			</form>
		</section>
	);
}

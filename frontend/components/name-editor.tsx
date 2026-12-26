"use client";

import {useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@/components/cast/button";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {t} from "@/lib/language";
import styles from "./app.module.css";

/** A name that is saved by a button once it differs from the stored one. */
export function NameEditor({
	label,
	value,
	maxLength = 80,
	onSave,
}: {
	label: string;
	value: string;
	maxLength?: number;
	onSave: (name: string) => Promise<void>;
}) {
	const id = useId();
	const [draft, setDraft] = useState(value);
	const [busy, setBusy] = useState(false);
	useEffect(() => setDraft(value), [value]);
	const changed = draft.trim() !== value && draft.trim() !== "";

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!changed) return;
		setBusy(true);
		try {
			await onSave(draft.trim());
		} finally {
			setBusy(false);
		}
	};

	return (
		<form className={styles.inline} onSubmit={submit}>
			<Field>
				<FieldLabel htmlFor={id} className={label.startsWith("#") ? styles.srOnly : undefined}>
					{label.replace(/^#/, "")}
				</FieldLabel>
				<Input id={id} value={draft} maxLength={maxLength} onChange={event => setDraft(event.target.value)} />
			</Field>
			{changed ? (
				<Button type="submit" variant="outline" disabled={busy} aria-busy={busy || undefined}>
					{t("Save")}
				</Button>
			) : null}
		</form>
	);
}

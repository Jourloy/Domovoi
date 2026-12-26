"use client";

import {useState} from "react";
import {Button} from "@/components/cast/button";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type Model, type TeamRole} from "@/lib/api";
import {t} from "@/lib/language";
import {judgedRole, roleName} from "@/lib/roles";
import {announceIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import styles from "./videos.module.css";

/** What came to a person before its role was told to go on without one. */
export function AcceptWaiting({models, team}: {models: Model[]; team: TeamRole[]}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	if (!ws.isOwner) return null;
	const accept = async (role: TeamRole) => {
		setBusy(true);
		try {
			const {accepted, waiting} = await api.acceptWaiting(ws.slug, role.id);
			toast.add({
				title: accepted === waiting
					? t("{n} work accepted|{n} works accepted", {n: accepted})
					: t("Accepted {accepted} of {waiting}. The rest are below the threshold or not evaluated and wait for your review.", {accepted, waiting}),
			});
			announceIssuesChanged();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not accept the work. Try again.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};
	return team
		.filter(role => role.autoAccept)
		.map(role => ({role, n: models.filter(model => !model.questionId && judgedRole(team, model)?.id === role.id).length}))
		.filter(({n}) => n > 0)
		.map(({role, n}) => (
			<div key={role.id} className={styles.acceptWaiting}>
				<p>
					{t("“{name}” now goes on without your review, but {n} work was handed in before that and waits for you.|“{name}” now goes on without your review, but {n} works were handed in before that and wait for you.", {n, name: roleName(role)})}
				</p>
				<Button variant="outline" disabled={busy} aria-busy={busy || undefined} onClick={() => void accept(role)}>
					{t("Accept by rule")}
				</Button>
			</div>
		));
}

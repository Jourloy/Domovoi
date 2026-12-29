"use client";

import {PlusIcon} from "lucide-react";
import {useCallback, useEffect, useState} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Link} from "@/components/navigation";
import {api, type Client, type Issue} from "@/lib/api";
import {t} from "@/lib/language";
import {useCreateIssue, useIssuesChanged} from "./create-issue";
import {StatusMark} from "./icons";
import {useWorkspace} from "./workspace";
import styles from "./issue.module.css";

/** The issues made for a deal, or for a contact and all its deals. */
export function ClientIssues({client, projectId}: {client: Client; projectId: string | null}) {
	const ws = useWorkspace();
	const create = useCreateIssue();
	const [issues, setIssues] = useState<Issue[] | "failed" | null>(null);
	const {contact, deal} = client;
	const [dealId, contactId] = [deal?.id, deal ? undefined : contact?.id];
	const load = useCallback(() => {
		api.issues(ws.slug, {deal: dealId, contact: contactId}).then(
			setIssues,
			() => setIssues(current => current ?? "failed")
		);
	}, [ws.slug, dealId, contactId]);
	useEffect(load, [load]);
	useIssuesChanged(load);

	return (
		<section className={styles.section} aria-labelledby="client-issues-title">
			<div className={styles.sectionHeader}>
				<h2 id="client-issues-title" className={styles.h2}>
					{t("Issues")}
				</h2>
				<Button variant="outline" onClick={() => create({projectId, client})}>
					<PlusIcon aria-hidden="true" strokeWidth={1.5} />
					{t("New issue")}
				</Button>
			</div>
			{issues === "failed" ? (
				<p className={styles.muted}>{t("Could not load the issues")}</p>
			) : issues?.length ? (
				<ul className={styles.children}>
					{issues.map(issue => (
						<li key={issue.id}>
							<StatusMark status={issue.status} statuses={ws.statuses} />
							<span className={styles.identifier}>{issue.identifier}</span>
							<Link href={`/w/${ws.slug}/issue/${issue.identifier}`}>{issue.title}</Link>
						</li>
					))}
				</ul>
			) : issues ? (
				<p className={styles.muted}>{t("No issues for this client yet. A demo, for example, can be one.")}</p>
			) : null}
		</section>
	);
}

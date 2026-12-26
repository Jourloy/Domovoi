import {useState} from "react";
import {Badge} from "@jourloy/00/ui/badge";
import {Button, OnFoil} from "@/components/cast/button";
import {main} from "@/components/cast/figures";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type Comment, type RoleRequest} from "@/lib/api";
import {startedStep} from "@/lib/format";
import {t} from "@/lib/language";
import {announceIssuesChanged} from "./create-issue";
import {StatusIcon, WaitingIcon} from "./icons";
import {useWorkspace} from "./workspace";
import styles from "./issue.module.css";

/** An agent asks for another role in its comment `question`, and a person decides. */
export function AskedOf({request, question, identifier}: {request: RoleRequest; question: Comment; identifier: string}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	const decide = async (allow: boolean) => {
		setBusy(true);
		try {
			await api.decideRequest(ws.slug, identifier, request.id, allow);
			announceIssuesChanged();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not save the decision. Try again.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};
	return (
		<OnFoil value={true}>
			<section {...main} className={styles.question} aria-labelledby="question-title">
				<WaitingIcon />
				<p>
					<strong id="question-title">
						{t("{agent} asks the role “{role}” for help.", {agent: question.author.name || t("An agent"), role: request.role.name})}
					</strong>{" "}
					{request.items.map(item => item.title).join(", ")}. <a href={`#comment-${question.id}`}>{t("What exactly")}</a>
				</p>
				{ws.isHuman ? (
					<>
						<Button size="sm" disabled={busy} onClick={() => void decide(true)}>{t("Allow")}</Button>
						<Button size="sm" variant="outline" disabled={busy} onClick={() => void decide(false)}>{t("Decline")}</Button>
					</>
				) : null}
			</section>
		</OnFoil>
	);
}

/** What the agents of an issue have asked other roles for and what came of it. */
export function Requests({requests}: {requests: RoleRequest[]}) {
	const ws = useWorkspace();
	const waits = requests.some(request => request.issues.some(({status}) => status.type !== "completed" && status.type !== "canceled"));
	return (
		<section className={styles.section} aria-labelledby="requests-title">
			<h2 id="requests-title" className={styles.h2}>{t("Asked of the team")}</h2>
			{waits ? <p className={styles.muted}>{t("The agent goes on once all of this is done.")}</p> : null}
			<ul className={styles.children}>
				{requests.map(request =>
					request.state === "granted"
						? request.issues.map(issue => (
								<li key={issue.id}>
									<StatusIcon type={issue.status.type} name={issue.status.name} step={startedStep(issue.status, ws.statuses)} />
									<span className={styles.identifier}>{issue.identifier}</span>
									<Link href={`/w/${ws.slug}/issue/${issue.identifier}`}>{issue.title}</Link>
									<Badge variant="outline">{request.role.name}</Badge>
								</li>
							))
						: request.items.map((item, index) => (
								<li key={`${request.id}-${index}`}>
									<span>{item.title}</span>
									<Badge variant="outline">{request.role.name}</Badge>
									<span className={styles.muted}>{request.state === "asked" ? t("not decided yet") : t("declined")}</span>
								</li>
							))
				)}
			</ul>
		</section>
	);
}

"use client";

import {PauseIcon, PlayIcon, PlusIcon, Trash2Icon} from "lucide-react";
import {useCallback, useState} from "react";
import {Button} from "@/components/cast/button";
import {sheet} from "@/components/cast/figures";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type Recurrence, type TeamRole} from "@/lib/api";
import {formatDay} from "@/lib/format";
import {t} from "@/lib/language";
import {scheduleText} from "@/lib/recurrences";
import {roleKey, roleName, teamOf} from "@/lib/roles";
import {Confirm} from "./confirm";
import {announceIssuesChanged, useCreateIssue} from "./create-issue";
import {PageHeader} from "./page-header";
import {PAGE, PagedList} from "./paged-list";
import {useRoles} from "./use-roles";
import {useWorkspace} from "./workspace";
import styles from "./recurrences.module.css";

/** Every recurring issue of the workspace: what comes, when, and the last issue made. */
export function RecurrencesPage() {
	const ws = useWorkspace();
	const [roles] = useRoles();
	const create = useCreateIssue();
	const load = useCallback(
		(offset: number) =>
			api.recurrences(ws.slug).then(({recurrences}) => ({
				items: recurrences.slice(offset, offset + PAGE),
				total: recurrences.length,
			})),
		[ws.slug]
	);
	return (
		<>
			<PageHeader
				title={t("Recurring")}
				description={t("Issues that Domovoi creates on its own on a schedule.")}
				actions={
					<Button onClick={() => create({repeat: "week"})}>
						<PlusIcon aria-hidden="true" strokeWidth={1.5} />
						{t("New recurring issue")}
					</Button>
				}
			/>
			<section aria-label={t("Recurring issues")}>
				<PagedList
					load={load}
					empty={
						<Empty>
							<EmptyHeader>
								<EmptyTitle>{t("No recurring issues yet")}</EmptyTitle>
								<EmptyDescription>
									{t("Set one up for regular work. For example, updating dependencies every week or going through Steam reviews on Mondays.")}
								</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button onClick={() => create({repeat: "week"})}>{t("Create recurring issue")}</Button>
							</EmptyContent>
						</Empty>
					}
				>
					{(recurrences: Recurrence[]) => (
						<ul {...sheet} className={styles.rows}>
							{recurrences.map(recurrence => (
								<Row key={recurrence.id} recurrence={recurrence} roles={roles?.roles ?? []} />
							))}
						</ul>
					)}
				</PagedList>
			</section>
		</>
	);
}

function Row({recurrence, roles}: {recurrence: Recurrence; roles: TeamRole[]}) {
	const ws = useWorkspace();
	const edit = useCreateIssue();
	const [busy, setBusy] = useState(false);
	const {id, title, schedule, paused, nextOn, issue} = recurrence;
	const assignee = recurrence.assigneeId ? ws.member(recurrence.assigneeId) : undefined;
	const role = teamOf(roles, recurrence.projectId).find(item => roleKey(item) === recurrence.roleId);
	const project = ws.projects.find(item => item.id === recurrence.projectId);

	const run = async (work: () => Promise<unknown>, failure: string) => {
		setBusy(true);
		try {
			await work();
			announceIssuesChanged();
		} catch (cause) {
			toast.add({title: errorText(cause, failure), type: "error"});
		} finally {
			setBusy(false);
		}
	};
	const pauseLabel = paused ? t("Resume: {title}", {title}) : t("Pause: {title}", {title});

	return (
		<li className={styles.row}>
			<div className={styles.main}>
				<button type="button" className={styles.name} onClick={() => edit({recurrence})}>
					{title}
				</button>
				<span className={styles.quiet}>
					{[scheduleText(schedule), project?.name, role && roleName(role), assignee?.name].filter(Boolean).join(" · ")}
				</span>
			</div>
			<div className={styles.last}>
				{issue ? (
					<>
						<Link href={`/w/${ws.slug}/issue/${issue.identifier}`}>{issue.identifier}</Link>
						<span className={styles.quiet}>{issue.status.name}</span>
					</>
				) : (
					<span className={styles.quiet}>{t("No issues yet")}</span>
				)}
			</div>
			<span className={`${styles.next} ${styles.quiet}`}>{paused ? t("Paused") : t("Next {day}", {day: formatDay(nextOn)})}</span>
			<div className={styles.actions}>
				<Button
					variant="ghost"
					size="icon"
					aria-label={pauseLabel}
					title={paused ? t("Resume") : t("Pause")}
					disabled={busy}
					onClick={() =>
						void run(() => api.saveRecurrence(ws.slug, id, {...recurrence, paused: !paused}), t("Could not change the recurring issue."))
					}
				>
					{paused ? <PlayIcon aria-hidden="true" strokeWidth={1.5} /> : <PauseIcon aria-hidden="true" strokeWidth={1.5} />}
				</Button>
				<Confirm
					trigger={
						<Button variant="ghost" size="icon" aria-label={t("Delete recurring issue: {title}", {title})} title={t("Delete recurring issue")} disabled={busy}>
							<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
						</Button>
					}
					title={t("Delete the recurring issue “{title}”?", {title})}
					description={t("No new issues will be created on this schedule. The ones already created will stay.")}
					action={t("Delete recurring issue")}
					onConfirm={() => void run(() => api.deleteRecurrence(ws.slug, id), t("Could not delete the recurring issue."))}
				/>
			</div>
		</li>
	);
}

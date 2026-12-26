"use client";

import {ArchiveRestoreIcon} from "lucide-react";
import {useCallback, useState} from "react";
import {Button} from "@/components/cast/button";
import {sheet} from "@/components/cast/figures";
import {Empty, EmptyDescription, EmptyHeader, EmptyTitle} from "@/components/cast/empty";
import {ToggleGroup, ToggleGroupItem} from "@/components/cast/toggle-group";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {modes} from "@/lib/analyses";
import {api, errorText} from "@/lib/api";
import {archiveItems, days, deletionText, type ArchiveItem, type ArchiveKind} from "@/lib/archive";
import {issueNames} from "@/lib/issues";
import {rich, t} from "@/lib/language";
import {announceIssuesChanged} from "./create-issue";
import {LabelMark} from "./label";
import {PageHeader} from "./page-header";
import {PAGE, PagedList} from "./paged-list";
import {useWorkspace} from "./workspace";
import styles from "./archive.module.css";

function Restore({kind, id, name, onRestored}: {kind: ArchiveKind; id: string; name: string; onRestored?: () => void}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	const restore = async () => {
		setBusy(true);
		try {
			await api.restore(ws.slug, kind, id);
			toast.add({title: t("Restored from the archive")});
			announceIssuesChanged();
			onRestored?.();
			// A failed refresh keeps the previous list of projects; the next change reads it again.
			if (kind === "projects") await ws.reload().catch(() => {});
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not restore from the archive.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};
	return (
		<Button
			variant="outline"
			size="sm"
			aria-label={t("Restore from the archive: {name}", {name})}
			disabled={busy}
			aria-busy={busy || undefined}
			onClick={() => void restore()}
		>
			<ArchiveRestoreIcon aria-hidden="true" strokeWidth={1.5} data-icon="inline-start" />
			{t("Restore")}
		</Button>
	);
}

/** On the page of an archived issue or report: what will happen to it and the way back. */
export function ArchiveNotice({
	what,
	deletesAt,
	...item
}: {
	kind: ArchiveKind;
	id: string;
	name: string;
	/** What it is, for a person. */
	what: string;
	deletesAt: string;
	onRestored?: () => void;
}) {
	return (
		<div className={styles.notice}>
			<p>
				{rich("<b>{what} archived.</b> {deletionText}, files included.", {b: text => <strong>{text}</strong>, what, deletionText: deletionText(deletesAt)})}
			</p>
			<Restore {...item} />
		</div>
	);
}

function Row({item}: {item: ArchiveItem}) {
	const {slug} = useWorkspace();
	const base = `/w/${slug}`;
	const shown =
		item.list === "projects"
			? {name: item.name, note: t("Project · {n} issue|Project · {n} issues", {n: item.issueCount})}
			: item.list === "issues"
				? {
						name: item.title,
						href: `${base}/issue/${item.identifier}`,
						note: [issueNames[item.kind], item.identifier, item.project].filter(Boolean).join(" · "),
					}
				: {name: item.name, href: `${base}/analysis/${item.id}`, note: modes[item.mode]};
	return (
		<li className={styles.row}>
			<div className={styles.main}>
				{shown.href ? (
					<Link className={styles.name} href={shown.href}>
						{shown.name}
					</Link>
				) : (
					<span className={styles.name}>
						{item.list === "projects" ? <LabelMark color={item.color} icon={item.icon} /> : null}
						{shown.name}
					</span>
				)}
				<span className={styles.quiet}>{shown.note}</span>
			</div>
			<span className={styles.quiet}>{deletionText(item.deletesAt)}</span>
			<Restore kind={item.list} id={item.id} name={shown.name} />
		</li>
	);
}

const filters: {value: ArchiveKind | "all"; label: string}[] = [
	{value: "all", get label() { return t("All"); }},
	{value: "projects", get label() { return t("Projects"); }},
	{value: "issues", get label() { return t("Issues"); }},
	{value: "analyses", get label() { return t("Analysis"); }},
];

export function ArchivePage() {
	const {slug, workspace, isOwner} = useWorkspace();
	const [only, setOnly] = useState<ArchiveKind | "all">("all");
	const load = useCallback(
		async (offset: number) => {
			const items = archiveItems(await api.archive(slug), only);
			return {items: items.slice(offset, offset + PAGE), total: items.length};
		},
		[slug, only]
	);
	const {archiveAfter, deleteAfter} = workspace.archive;
	return (
		<>
			<PageHeader
				title={t("Archive")}
				description={
					<>
						{t("Completed and canceled issues and analysis reports move here after {days}, projects when you archive them yourself. After {days2} in the archive, everything is deleted for good, files included.", {days: days(archiveAfter), days2: days(deleteAfter)})}{" "}
						{isOwner ? <Link href={`/w/${slug}/settings?tab=workspace`}>{t("Change the periods")}</Link> : null}
					</>
				}
			/>
			<ToggleGroup
				aria-label={t("What to show")}
				variant="outline"
				size="sm"
				value={[only]}
				onValueChange={([next]) => next && setOnly(next as ArchiveKind | "all")}
			>
				{filters.map(({value, label}) => (
					<ToggleGroupItem key={value} value={value}>
						{label}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<section aria-label={t("Archive")}>
				<PagedList
					load={load}
					empty={
						<Empty>
							<EmptyHeader>
								<EmptyTitle>{t("Nothing here")}</EmptyTitle>
								<EmptyDescription>
									{t("To archive a project, open it and choose “Archive” in the actions menu.")}
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					}
				>
					{(items: ArchiveItem[]) => (
						<ul {...sheet} className={styles.rows}>
							{items.map(item => (
								<Row key={item.id} item={item} />
							))}
						</ul>
					)}
				</PagedList>
			</section>
		</>
	);
}

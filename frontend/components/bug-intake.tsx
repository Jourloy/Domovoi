"use client";

import {CopyIcon} from "lucide-react";
import {useEffect, useState} from "react";
import {Button} from "@/components/cast/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/cast/dialog";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Spinner} from "@jourloy/00/ui/spinner";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type BugIntake, type Project} from "@/lib/api";
import {formatDate, statusesFor} from "@/lib/format";
import {t} from "@/lib/language";
import {Confirm} from "./confirm";
import {LabelsPicker, StatusPicker} from "./pickers";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./bug-intake.module.css";

const example = (link: string) => t("POST {link}\nContent-Type: application/json\n\n{\n  \"title\": \"The character falls through the floor\",\n  \"description\": \"Level 2, after a jump by the wall.\",\n  \"details\": {\"version\": \"1.4.0\", \"platform\": \"Windows\"},\n  \"screenshots\": [\"data:image/png;base64,…\"]\n}", {link});

function failed(cause: unknown, fallback: string) {
	toast.add({title: errorText(cause, fallback), type: "error"});
}

async function copy(text: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.add({title: t("Link copied")});
	} catch {
		toast.add({
			title: t("Could not copy. Select the link and copy it manually."),
			type: "error",
		});
	}
}

/** The link a project's game or site sends bugs to. Where they go is chosen here, the app only tells what happened. */
export function BugIntakeDialog({project, onClose}: {project: Project; onClose: () => void}) {
	const ws = useWorkspace();
	const [intake, setIntake] = useState<BugIntake | null | undefined>(undefined);
	const [link, setLink] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		let alive = true;
		api.bugIntake(ws.slug, project.id).then(
			({intake}) => alive && setIntake(intake),
			cause => {
				failed(cause, t("Could not open bug intake. Try again."));
				onClose();
			}
		);
		return () => {
			alive = false;
		};
	}, [ws.slug, project.id, onClose]);

	const issue = async () => {
		setBusy(true);
		try {
			const opened = await api.openBugIntake(ws.slug, project.id);
			setIntake(opened.intake);
			setLink(`${window.location.origin}/api/v1/intake/${opened.token}`);
		} catch (cause) {
			failed(cause, t("Could not issue a link. Try again."));
		} finally {
			setBusy(false);
		}
	};
	const save = async (input: {statusId?: string; labelIds?: string[]}) => {
		try {
			setIntake((await api.saveBugIntake(ws.slug, project.id, input)).intake);
		} catch (cause) {
			failed(cause, t("Could not save. Try again."));
		}
	};
	const close = async () => {
		try {
			await api.closeBugIntake(ws.slug, project.id);
			setIntake(null);
			setLink(null);
		} catch (cause) {
			failed(cause, t("Could not turn off bug intake. Try again."));
		}
	};

	const status = intake
		? (ws.statuses.find(item => item.id === intake.statusId) ?? ws.statuses[0])
		: null;
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Bug intake")}</DialogTitle>
					<DialogDescription>
						{t("The project's game or site sends bugs to a link, and they become issues in “{name}”. The status and labels are chosen here: the app sends only a description, its own fields, and screenshots.", {name: project.name})}
					</DialogDescription>
				</DialogHeader>
				{intake === undefined ? (
					<div className={styles.loading}>
						<Spinner aria-label={t("Loading")} />
					</div>
				) : intake === null || !status ? (
					<p className={styles.note}>
						{t("Bug intake is off. Turn it on to get a link for the code of the game or site.")}
					</p>
				) : (
					<div className={styles.body}>
						<div className={styles.row}>
							<Field>
								<FieldLabel>{t("Status of new bugs")}</FieldLabel>
								<StatusPicker
									statuses={statusesFor(ws.statuses, project, status.id)}
									value={status}
									layout="chip"
									onChange={next => void save({statusId: next.id})}
								/>
							</Field>
							<Field>
								<FieldLabel>{t("Labels")}</FieldLabel>
								<LabelsPicker
									labels={ws.labels}
									value={ws.labels.filter(label => intake.labelIds.includes(label.id))}
									layout="chip"
									onChange={labelIds => void save({labelIds})}
									onCreate={async name => {
										const {label} = await api.createLabel(ws.slug, {name});
										await ws.reload();
										return label;
									}}
								/>
							</Field>
						</div>
						<Field>
							<FieldLabel>{t("Link")}</FieldLabel>
							{link ? (
								<>
									<code className={app.secret}>{link}</code>
									<FieldDescription>
										{t("The link is shown once. Save it in the code of the game or site: after this window closes, no one can see it again.")}
									</FieldDescription>
								</>
							) : (
								<FieldDescription>
									{t("Issued {date}. If the link is lost, issue a new one. The old one will stop working.", {date: formatDate(intake.issuedAt)})}
								</FieldDescription>
							)}
						</Field>
						<Field>
							<FieldLabel>{t("How to send a bug")}</FieldLabel>
							<pre className={styles.example}>{example(link ?? "<link>")}</pre>
							<FieldDescription>
								{t("Only the title field is required. Up to 3 screenshots in PNG, JPEG, or WebP, 5\u00a0MB each. The project accepts up to 60 bugs an hour.")}
							</FieldDescription>
						</Field>
					</div>
				)}
				<DialogFooter>
					{intake ? (
						<Confirm
							trigger={
								<Button type="button" variant="ghost" className={styles.off}>
									{t("Turn off intake")}
								</Button>
							}
							title={t("Turn off bug intake?")}
							description={t("The link will stop working. Bugs already received will stay as issues of the project.")}
							action={t("Turn off")}
							onConfirm={() => void close()}
						/>
					) : null}
					{link ? (
						<Button type="button" variant="outline" onClick={() => void copy(link)}>
							<CopyIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Copy link")}
						</Button>
					) : intake ? (
						<Confirm
							trigger={
								<Button type="button" variant="outline" disabled={busy}>
									{t("Issue a new link")}
								</Button>
							}
							title={t("Issue a new link?")}
							description={t("The old link will stop working: a game or site that uses it can no longer send bugs.")}
							action={t("Issue##a link")}
							onConfirm={() => void issue()}
						/>
					) : intake === null ? (
						<Button
							type="button"
							disabled={busy}
							aria-busy={busy || undefined}
							onClick={() => void issue()}
						>
							{t("Turn on intake")}
						</Button>
					) : null}
					{intake ? <Button onClick={onClose}>{t("Done")}</Button> : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

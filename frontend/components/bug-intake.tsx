"use client";

import {CopyIcon} from "lucide-react";
import {useEffect, useState} from "react";
import {Button} from "@jourloy/00/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@jourloy/00/ui/dialog";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Spinner} from "@jourloy/00/ui/spinner";
import {toast} from "@jourloy/00/ui/toast";
import {api, errorText, type BugIntake, type Project} from "@/lib/api";
import {formatDate} from "@/lib/format";
import {Confirm} from "./confirm";
import {LabelsPicker, StatusPicker} from "./pickers";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./bug-intake.module.css";

const example = (link: string) => `POST ${link}
Content-Type: application/json

{
  "title": "The character falls through the floor",
  "description": "Level 2, after a jump by the wall.",
  "details": {"version": "1.4.0", "platform": "Windows"},
  "screenshots": ["data:image/png;base64,…"]
}`;

function failed(cause: unknown, fallback: string) {
	toast.add({title: errorText(cause, fallback), type: "error"});
}

async function copy(text: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.add({title: "Link copied"});
	} catch {
		toast.add({
			title: "Could not copy. Select the link and copy it manually.",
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
				failed(cause, "Could not open bug intake. Try again.");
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
			failed(cause, "Could not issue a link. Try again.");
		} finally {
			setBusy(false);
		}
	};
	const save = async (input: {statusId?: string; labelIds?: string[]}) => {
		try {
			setIntake((await api.saveBugIntake(ws.slug, project.id, input)).intake);
		} catch (cause) {
			failed(cause, "Could not save. Try again.");
		}
	};
	const close = async () => {
		try {
			await api.closeBugIntake(ws.slug, project.id);
			setIntake(null);
			setLink(null);
		} catch (cause) {
			failed(cause, "Could not turn off bug intake. Try again.");
		}
	};

	const status = intake
		? (ws.statuses.find(item => item.id === intake.statusId) ?? ws.statuses[0])
		: null;
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel="Close">
				<DialogHeader>
					<DialogTitle>Bug intake</DialogTitle>
					<DialogDescription>
						The project's game or site sends bugs to a link, and they become issues in “
						{project.name}”. The status and labels are chosen here: the app sends only
						a description, its own fields, and screenshots.
					</DialogDescription>
				</DialogHeader>
				{intake === undefined ? (
					<div className={styles.loading}>
						<Spinner aria-label="Loading" />
					</div>
				) : intake === null || !status ? (
					<p className={styles.note}>
						Bug intake is off. Turn it on to get a link for the code of the game or site.
					</p>
				) : (
					<div className={styles.body}>
						<div className={styles.row}>
							<Field>
								<FieldLabel>Status of new bugs</FieldLabel>
								<StatusPicker
									statuses={ws.statuses}
									value={status}
									layout="chip"
									onChange={next => void save({statusId: next.id})}
								/>
							</Field>
							<Field>
								<FieldLabel>Labels</FieldLabel>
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
							<FieldLabel>Link</FieldLabel>
							{link ? (
								<>
									<code className={app.secret}>{link}</code>
									<FieldDescription>
										The link is shown once. Save it in the code of the game or site:
										after this window closes, no one can see it again.
									</FieldDescription>
								</>
							) : (
								<FieldDescription>
									Issued {formatDate(intake.issuedAt)}. If the link is lost,
									issue a new one. The old one will stop working.
								</FieldDescription>
							)}
						</Field>
						<Field>
							<FieldLabel>How to send a bug</FieldLabel>
							<pre className={styles.example}>{example(link ?? "<link>")}</pre>
							<FieldDescription>
								Only the title field is required. Up to 3 screenshots in PNG, JPEG, or WebP,
								5&nbsp;MB each. The project accepts up to 60 bugs an hour.
							</FieldDescription>
						</Field>
					</div>
				)}
				<DialogFooter>
					{intake ? (
						<Confirm
							trigger={
								<Button type="button" variant="ghost" className={styles.off}>
									Turn off intake
								</Button>
							}
							title="Turn off bug intake?"
							description="The link will stop working. Bugs already received will stay as issues of the project."
							action="Turn off"
							onConfirm={() => void close()}
						/>
					) : null}
					{link ? (
						<Button type="button" variant="outline" onClick={() => void copy(link)}>
							<CopyIcon aria-hidden="true" strokeWidth={1.5} />
							Copy link
						</Button>
					) : intake ? (
						<Confirm
							trigger={
								<Button type="button" variant="outline" disabled={busy}>
									Issue a new link
								</Button>
							}
							title="Issue a new link?"
							description="The old link will stop working: a game or site that uses it can no longer send bugs."
							action="Issue"
							onConfirm={() => void issue()}
						/>
					) : intake === null ? (
						<Button
							type="button"
							disabled={busy}
							aria-busy={busy || undefined}
							onClick={() => void issue()}
						>
							Turn on intake
						</Button>
					) : null}
					{intake ? <Button onClick={onClose}>Done</Button> : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

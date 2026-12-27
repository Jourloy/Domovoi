"use client";

import {CopyIcon} from "lucide-react";
import {useEffect, useState} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Field, FieldDescription, FieldLabel} from "@jourloy/00/ui/field";
import {Spinner} from "@jourloy/00/ui/spinner";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type DealForm, type Project} from "@/lib/api";
import {formatDate} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {roleName, sorterOf, teamOf} from "@/lib/roles";
import {Confirm} from "./confirm";
import {AssigneePicker} from "./pickers";
import {teamLink} from "./stage";
import {useRoles} from "./use-roles";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./bug-intake.module.css";

/** The code of a page. The names of the known fields are the API's, the others are the site's own. */
const example = (link: string) => `<form id="request">
  <input name="name" required>
  <input name="email" type="email" required>
  <input name="Budget">
  <textarea name="text" required></textarea>
  <input name="files" type="file" multiple>
  <button>Send</button>
</form>
<script>
  const form = document.getElementById("request");
  const read = file => new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done({name: file.name, data: reader.result});
    reader.onerror = fail;
    reader.readAsDataURL(file);
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const data = new FormData(form);
    const files = await Promise.all(
      data.getAll("files").filter(file => file.size).map(read));
    data.delete("files");
    const {text, name, email, phone, company, ...fields} =
      Object.fromEntries(data);
    const answer = await fetch("${link}", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({text, name, email, phone, company, fields, files}),
    });
    alert(answer.ok ? "Thank you!" : "Could not send. Try again.");
  });
</script>`;

function failed(cause: unknown, fallback: string) {
	toast.add({title: errorText(cause, fallback), type: "error"});
}

async function copy(text: string, done: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.add({title: done});
	} catch {
		toast.add({title: t("The browser blocked copying. Select the text and copy it manually."), type: "error"});
	}
}

/** The link the form of a site sends requests of clients to, and who leads the deals they become. */
export function RequestFormDialog({project, onClose}: {project: Project; onClose: () => void}) {
	const ws = useWorkspace();
	const [roles] = useRoles();
	const [form, setForm] = useState<DealForm | null | undefined>(undefined);
	const [link, setLink] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		let alive = true;
		api.dealForm(ws.slug, project.id).then(
			({form}) => alive && setForm(form),
			cause => {
				if (!alive) return;
				failed(cause, t("Could not open the request form. Try again."));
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
			const opened = await api.openDealForm(ws.slug, project.id);
			setForm(opened.form);
			setLink(`${window.location.origin}/api/v1/requests/${opened.token}`);
		} catch (cause) {
			failed(cause, t("Could not issue a link. Try again."));
		} finally {
			setBusy(false);
		}
	};
	const save = async (ownerId: string | null) => {
		try {
			setForm((await api.saveDealForm(ws.slug, project.id, {ownerId})).form);
		} catch (cause) {
			failed(cause, t("Could not save. Try again."));
		}
	};
	const close = async () => {
		try {
			await api.closeDealForm(ws.slug, project.id);
			setForm(null);
			setLink(null);
		} catch (cause) {
			failed(cause, t("Could not turn off the request form. Try again."));
		}
	};

	const sorter = roles ? sorterOf(teamOf(roles.roles, project.id)) : null;
	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Request form")}</DialogTitle>
					<DialogDescription>
						{t("The form of your site sends requests of clients to a link, and they become deals in “{name}”. The text and all the fields are kept as they came.", {name: project.name})}
					</DialogDescription>
				</DialogHeader>
				{form === undefined ? (
					<div className={styles.loading}>
						<Spinner aria-label={t("Loading")} />
					</div>
				) : form === null ? (
					<p className={styles.note}>{t("The form is not connected. Turn it on to get a link and an example for the code of the site.")}</p>
				) : (
					<div className={styles.body}>
						<Field>
							<FieldLabel>{t("Who leads new deals")}</FieldLabel>
							<AssigneePicker
								members={ws.members.filter(member => member.kind === "human")}
								value={form.owner}
								layout="chip"
								title={t("Who leads new deals")}
								none={t("Anybody")}
								onChange={ownerId => void save(ownerId)}
							/>
							{roles ? (
								<FieldDescription>
									{sorter
										? rich("First a request is sorted out by “{role}” from the <a>team of the project</a>.", {role: roleName(sorter), a: text => <Link href={teamLink(ws.slug, project.id)}>{text}</Link>})
										: rich("Nobody sorts requests out: they come to people at once. An agent for that is chosen in the <a>team of the project</a>.", {a: text => <Link href={teamLink(ws.slug, project.id)}>{text}</Link>})}
								</FieldDescription>
							) : null}
						</Field>
						<Field>
							<FieldLabel>{t("Link")}</FieldLabel>
							{link ? (
								<>
									<code className={app.secret}>{link}</code>
									<FieldDescription>
										{t("The link is shown once. Put it into the code of the site now: after this window closes, no one can see it again.")}
									</FieldDescription>
								</>
							) : (
								<FieldDescription>
									{t("Issued {date}. If the link is lost, issue a new one. The old one will stop working.", {date: formatDate(form.issuedAt)})}
								</FieldDescription>
							)}
						</Field>
						<Field>
							<FieldLabel>{t("Example for the page")}</FieldLabel>
							<pre className={styles.example}>{example(link ?? "<link>")}</pre>
							<FieldDescription>
								{t("Domovoi knows the fields text, name, email, phone and company and finds the contact by them. Up to 30 fields of your own go to the deal next to the text. The project takes up to 60 requests an hour.")}{" "}
								{t("A request takes up to 5 files, 15 MB in all. They are kept with the deal.")}
							</FieldDescription>
						</Field>
					</div>
				)}
				<DialogFooter>
					{form ? (
						<Confirm
							trigger={
								<Button type="button" variant="ghost" className={styles.off}>
									{t("Turn off the form")}
								</Button>
							}
							title={t("Turn off the request form?")}
							description={t("The link will stop working, and the form on the site will get an error. Deals already received will stay.")}
							action={t("Turn off")}
							onConfirm={() => void close()}
						/>
					) : null}
					{link ? (
						<>
							<Button type="button" variant="outline" onClick={() => void copy(link, t("Link copied"))}>
								<CopyIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Copy link")}
							</Button>
							<Button type="button" variant="outline" onClick={() => void copy(example(link), t("Example copied"))}>
								<CopyIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Copy example")}
							</Button>
						</>
					) : form ? (
						<Confirm
							trigger={
								<Button type="button" variant="outline" disabled={busy}>
									{t("Issue a new link")}
								</Button>
							}
							title={t("Issue a new link?")}
							description={t("The old link will stop working: a form that uses it can no longer send requests.")}
							action={t("Issue##a link")}
							onConfirm={() => void issue()}
						/>
					) : form === null ? (
						<Button type="button" disabled={busy} aria-busy={busy || undefined} onClick={() => void issue()}>
							{t("Turn on the form")}
						</Button>
					) : null}
					{form ? <Button onClick={onClose}>{t("Done")}</Button> : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

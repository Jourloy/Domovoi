"use client";

import {CopyIcon} from "lucide-react";
import {useEffect, useId, useState} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Spinner} from "@jourloy/00/ui/spinner";
import {toast} from "@jourloy/00/ui/toast";
import {Link} from "@/components/navigation";
import {api, errorText, type Blog} from "@/lib/api";
import {languageName} from "@/lib/analytics";
import {rich, t} from "@/lib/language";
import {Confirm} from "./confirm";
import {announceIssuesChanged} from "./create-issue";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import styles from "./articles.module.css";

const failed = (cause: unknown, fallback: string) => toast.add({title: errorText(cause, fallback), type: "error"});

/** The variable the blog reads the key from, as `backend/src/blog.md` calls it. */
const VARIABLE = "DOMOVOI_BLOG_KEY";

/** Where the articles of a project go. An agent connects the blog by an issue, and the owner puts the key into it. */
export function BlogDialog({projectId, onClose}: {projectId: string; onClose: () => void}) {
	const ws = useWorkspace();
	const id = useId();
	const [blog, setBlog] = useState<Blog | null | undefined>(undefined);
	const [secret, setSecret] = useState<string | null>(null);
	const [address, setAddress] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		let alive = true;
		api.blog(ws.slug, projectId).then(
			({blog}) => {
				if (!alive) return;
				setBlog(blog);
				setAddress(blog?.address ?? "");
			},
			cause => {
				failed(cause, t("Could not open the blog settings. Try again."));
				onClose();
			}
		);
		return () => {
			alive = false;
		};
	}, [ws.slug, projectId, onClose]);

	const act = async (change: () => Promise<void>, fallback: string) => {
		setBusy(true);
		try {
			await change();
		} catch (cause) {
			failed(cause, fallback);
		}
		setBusy(false);
	};
	const connect = (kind?: "new" | "own") =>
		act(async () => {
			const made = await api.connectBlog(ws.slug, projectId, kind);
			setBlog(made.blog);
			setSecret(made.secret);
			announceIssuesChanged();
		}, t("Could not make a key. Try again."));
	const check = () =>
		act(async () => {
			setBlog((await api.saveBlogAddress(ws.slug, projectId, address.trim())).blog);
			announceIssuesChanged();
		}, t("Could not save the address. Try again."));
	const disconnect = () =>
		act(async () => {
			await api.disconnectBlog(ws.slug, projectId);
			setBlog(null);
			setSecret(null);
			setAddress("");
			announceIssuesChanged();
		}, t("Could not disconnect the blog. Try again."));
	const copy = async (text: string) => {
		try {
			await navigator.clipboard.writeText(text);
			toast.add({title: t("Key copied")});
		} catch {
			toast.add({title: t("Could not copy. Select the key and copy it manually."), type: "error"});
		}
	};

	return (
		<Dialog open onOpenChange={next => (next ? null : onClose())}>
			<DialogContent className={app.createDialog} closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>{t("Blog")}</DialogTitle>
					<DialogDescription>{t("Accepted articles go here in every language. Domovoi sends them to an address of your site, and the site keeps and shows them itself.")}</DialogDescription>
				</DialogHeader>
				{blog === undefined ? (
					<Spinner aria-label={t("Loading")} />
				) : blog === null ? (
					<div className={styles.choice}>
						<section>
							<h3 className={app.h3}>{t("The project has a blog")}</h3>
							<p className={app.muted}>{t("An agent looks at how the blog keeps its articles and teaches it to take them from Domovoi. What is already there stays.")}</p>
							<Button disabled={busy} onClick={() => void connect("own")}>{t("Connect the blog")}</Button>
						</section>
						<section>
							<h3 className={app.h3}>{t("There is no blog yet")}</h3>
							<p className={app.muted}>{t("An agent makes one on the site of the project: a table for articles in several languages, pages, and everything search engines need.")}</p>
							<Button variant="outline" disabled={busy} onClick={() => void connect("new")}>{t("Make a blog")}</Button>
						</section>
						<p className={app.muted}>{t("Either way you get an issue for the agent and a key. Nothing starts by itself: you hand the issue to an agent.")}</p>
					</div>
				) : (
					<div className={app.stack}>
						{blog.issue ? (
							<p className={styles.line}>
								{rich("1. Hand <a>{issue}</a> to an agent: it teaches the site to take articles.", {
									issue: blog.issue,
									a: text => <Link href={`/w/${ws.slug}/issue/${blog.issue}`}>{text}</Link>,
								})}
							</p>
						) : null}
						<Field>
							<FieldLabel>{t("2. Put the key into the settings of the site as {variable}", {variable: VARIABLE})}</FieldLabel>
							{secret ? (
								<>
									<code className={app.secret}>{secret}</code>
									<FieldDescription>{t("The key is shown once. Keep it like a password: do not put it into the code or the issue.")}</FieldDescription>
									<div>
										<Button type="button" variant="outline" size="sm" onClick={() => void copy(secret)}>
											<CopyIcon aria-hidden="true" strokeWidth={1.5} />
											{t("Copy key")}
										</Button>
									</div>
								</>
							) : (
								<>
									<FieldDescription>{t("The key has been shown already. If it is lost, make a new one: the old one stops working.")}</FieldDescription>
									<div>
										<Confirm
											trigger={<Button type="button" variant="outline" size="sm" disabled={busy}>{t("Make a new key")}</Button>}
											title={t("Make a new key?")}
											description={t("The site will not take articles until you put the new key into its settings.")}
											action={t("Make a new key")}
											onConfirm={() => void connect()}
										/>
									</div>
								</>
							)}
						</Field>
						<form
							noValidate
							onSubmit={event => {
								event.preventDefault();
								void check();
							}}
						>
							<Field>
								<FieldLabel htmlFor={`${id}-address`}>{t("3. Enter the address the agent has given")}</FieldLabel>
								<div className={styles.address}>
									<Input id={`${id}-address`} type="url" value={address} placeholder="https://example.com/api/domovoi" onChange={event => setAddress(event.target.value)} />
									<Button type="submit" disabled={busy || !address.trim()} aria-busy={busy || undefined}>{t("Check")}</Button>
								</div>
								{blog.works ? (
									<p className={styles.works} role="status">
										{t("The blog takes articles.")}
										{blog.languages.length ? ` ${t("Languages: {list}.", {list: blog.languages.map(languageName).join(", ")})}` : null}
									</p>
								) : blog.error ? (
									<FieldError>{t(blog.error)}</FieldError>
								) : null}
							</Field>
						</form>
					</div>
				)}
				{blog ? (
					<DialogFooter>
						<Confirm
							trigger={<Button type="button" variant="ghost" className={styles.off}>{t("Disconnect")}</Button>}
							title={t("Disconnect the blog?")}
							description={t("Articles already in the blog stay there. New ones will not go out.")}
							action={t("Disconnect")}
							onConfirm={() => void disconnect()}
						/>
						<Button onClick={onClose}>{t("Done")}</Button>
					</DialogFooter>
				) : null}
			</DialogContent>
		</Dialog>
	);
}

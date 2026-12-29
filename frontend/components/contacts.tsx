"use client";

import {PlusIcon, Trash2Icon, XIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/cast/button";
import {sheet} from "@jourloy/00/cast/figures";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {SelectBox} from "@jourloy/00/cast/select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {ApiError, api, errorText, type Contact, type Deal, type Project} from "@/lib/api";
import {channelNames, linkChannels, type Channel} from "@/lib/channels";
import {ago, count, formatDateTime} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {ChannelAddress, ChannelMark} from "./channel";
import {ClientIssues} from "./client-issues";
import {Confirm} from "./confirm";
import {ConversationList, NewConversation} from "./conversations";
import {DealRows} from "./deals";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {ProjectMark} from "./label";
import {Markdown} from "./markdown";
import {PageHeader} from "./page-header";
import {PagedList, SearchField, useSearch} from "./paged-list";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import issue from "./issue.module.css";
import list from "./issues.module.css";
import styles from "./contacts.module.css";

/** Where a contact can be written to, each network once. */
function channelsOf(contact: Contact): Channel[] {
	return [...new Set<Channel>([...(contact.email ? (["email"] as const) : []), ...contact.links.map(link => link.channel)])];
}

export function ContactsPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const router = useRouter();
	const {query, setQuery, q} = useSearch();
	const [creating, setCreating] = useState(false);
	const load = useCallback(
		(offset: number) => api.contacts(ws.slug, projectId, q, offset).then(({contacts, total}) => ({items: contacts, total})),
		[ws.slug, projectId, q]
	);

	return (
		<>
			<PageHeader
				title={t("Contacts")}
				description={t("A contact shows only the conversations of this project.")}
				actions={
					<Button onClick={() => setCreating(true)}>
						<PlusIcon aria-hidden="true" strokeWidth={1.5} />
						{t("New contact")}
					</Button>
				}
			/>
			<section className={list.view} aria-label={t("Contacts")}>
				<SearchField label={t("Name, company, email or username")} value={query} onChange={setQuery} />
				<PagedList
					load={load}
					empty={
						<Empty>
							<EmptyHeader>
								<EmptyTitle>{q ? t("Nothing found") : t("No contacts yet")}</EmptyTitle>
								<EmptyDescription>
									{q
										? t("Check the search or add a new contact.")
										: t("Add a contact yourself or ask an agent to add one to this project.")}
								</EmptyDescription>
							</EmptyHeader>
							{q ? null : (
								<EmptyContent>
									<Button onClick={() => setCreating(true)}>{t("Create contact")}</Button>
								</EmptyContent>
							)}
						</Empty>
					}
				>
					{(contacts: Contact[]) => (
						<ul {...sheet} className={styles.rows}>
							{contacts.map(contact => (
								<li key={contact.id} className={`${styles.row} ${styles.contact}`}>
									<div className={styles.main}>
										<Link href={`/w/${ws.slug}/contacts/${contact.id}?project=${projectId}`} className={styles.name}>
											{contact.name}
										</Link>
										{contact.organization ? <span className={styles.quiet}>{contact.organization}</span> : null}
									</div>
									<span className={styles.marks}>
										{channelsOf(contact).map(channel => (
											<ChannelMark key={channel} channel={channel} label />
										))}
									</span>
									<span className={styles.quiet}>
										{contact.conversationCount
											? count(contact.conversationCount, ["conversation", "conversations"])
											: t("No conversations yet")}
										{contact.lastMessageAt ? (
											<>
												,{" "}
												<time dateTime={contact.lastMessageAt} title={formatDateTime(contact.lastMessageAt)}>
													{ago(contact.lastMessageAt)}
												</time>
											</>
										) : null}
									</span>
								</li>
							))}
						</ul>
					)}
				</PagedList>
			</section>
			<ContactDialog
				projectId={projectId}
				open={creating}
				onClose={() => setCreating(false)}
				onSaved={contact => router.push(`/w/${ws.slug}/contacts/${contact.id}?project=${projectId}`)}
			/>
		</>
	);
}

function ContactDialog({
	projectId,
	contact,
	open,
	onClose,
	onSaved,
}: {
	/** Without it the dialog creates a contact. */
	contact?: Contact;
	projectId: string;
	open: boolean;
	onClose: () => void;
	onSaved: (contact: Contact) => void;
}) {
	return (
		<Dialog open={open} onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				{open ? <ContactForm projectId={projectId} contact={contact} onClose={onClose} onSaved={onSaved} /> : null}
			</DialogContent>
		</Dialog>
	);
}

function ContactForm({
	projectId,
	contact,
	onClose,
	onSaved,
}: {
	contact?: Contact;
	projectId: string;
	onClose: () => void;
	onSaved: (contact: Contact) => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const [name, setName] = useState(contact?.name ?? "");
	const [organization, setOrganization] = useState(contact?.organization ?? "");
	const [email, setEmail] = useState(contact?.email ?? "");
	const [links, setLinks] = useState<Contact["links"]>(contact?.links ?? [{channel: "telegram", value: ""}]);
	const [note, setNote] = useState(contact?.note ?? "");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const change = (index: number, patch: Partial<Contact["links"][number]>) =>
		setLinks(current => current.map((link, at) => (at === index ? {...link, ...patch} : link)));

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!name.trim()) {
			setError(t("Enter the name of the contact."));
			return;
		}
		const input = {name, organization, email: email.trim() || null, links: links.filter(link => link.value.trim()), note};
		setBusy(true);
		setError(null);
		try {
			const saved = contact
				? await api.updateContact(ws.slug, contact.id, input)
				: await api.createContact(ws.slug, {...input, projectId});
			announceIssuesChanged();
			onClose();
			onSaved(saved.contact);
		} catch (cause) {
			setError(errorText(cause, t("Could not save the contact. Try again.")));
			setBusy(false);
		}
	};

	return (
		<form onSubmit={submit} className={app.createForm} noValidate>
			<DialogHeader>
				<DialogTitle>{contact ? t("Edit contact") : t("New contact")}</DialogTitle>
				{contact ? <DialogDescription>{t("The changes will show in every project with this contact.")}</DialogDescription> : null}
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor={`${id}-name`}>{t("Name")}</FieldLabel>
				<Input
					id={`${id}-name`}
					value={name}
					maxLength={120}
					autoFocus
					aria-invalid={error && !name.trim() ? true : undefined}
					onChange={event => setName(event.target.value)}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-organization`}>{t("Company or project")}</FieldLabel>
				<Input
					id={`${id}-organization`}
					value={organization}
					maxLength={120}
					onChange={event => setOrganization(event.target.value)}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-email`}>{t("Email")}</FieldLabel>
				<Input id={`${id}-email`} type="email" value={email} maxLength={254} onChange={event => setEmail(event.target.value)} />
				{contact ? null : (
					<FieldDescription>{t("If the workspace already has this email, the existing contact is added to the project. Its details do not change.")}</FieldDescription>
				)}
			</Field>
			<fieldset className={styles.links}>
				<legend className={styles.legend}>{t("Social networks, phone and website")}</legend>
				{links.map((link, index) => (
					// The rows have no ids, and the fields take all of their state from the list.
					<div key={index} className={styles.link}>
						<SelectBox
							aria-label={t("Where, row {index}", {index: index + 1})}
							value={link.channel}
							onChange={next => change(index, {channel: next})}
							options={linkChannels.map(channel => ({value: channel, label: channelNames[channel]}))}
						/>
						<Input
							aria-label={t("{channel}: username, number or link", {channel: channelNames[link.channel]})}
							placeholder={t("Username, number or link")}
							value={link.value}
							maxLength={300}
							onChange={event => change(index, {value: event.target.value})}
						/>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label={t("Remove: {channel}", {channel: channelNames[link.channel]})}
							onClick={() => setLinks(current => current.filter((_, at) => at !== index))}
						>
							<XIcon aria-hidden="true" strokeWidth={1.5} />
						</Button>
					</div>
				))}
				{links.length < 30 ? (
					<Button
						type="button"
						variant="outline"
						className={styles.start}
						onClick={() =>
							setLinks(current => [
								...current,
								{channel: linkChannels.find(channel => !current.some(link => link.channel === channel)) ?? "website", value: ""},
							])
						}
					>
						<PlusIcon aria-hidden="true" strokeWidth={1.5} />
						{t("Add row")}
					</Button>
				) : null}
			</fieldset>
			<Field>
				<FieldLabel htmlFor={`${id}-note`}>{t("Note")}</FieldLabel>
				<Textarea id={`${id}-note`} rows={4} value={note} maxLength={10_000} onChange={event => setNote(event.target.value)} />
				<FieldDescription>
					{t("What they write about, who their audience is, why the project interests them. Workspace members and agents see the note.")}
				</FieldDescription>
			</Field>
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onClose}>
					{t("Cancel")}
				</Button>
				<Button type="submit" disabled={busy} aria-busy={busy || undefined}>
					{contact ? t("Save contact") : t("Create contact")}
				</Button>
			</DialogFooter>
		</form>
	);
}

export function ContactPage({id, project}: {id: string; project: Project}) {
	const projectId = project.id;
	const ws = useWorkspace();
	const router = useRouter();
	const [contact, setContact] = useState<Contact | "missing" | "failed" | null>(null);
	const [editing, setEditing] = useState(false);
	const [writing, setWriting] = useState(false);
	const [deals, setDeals] = useState<Deal[]>([]);

	const load = useCallback(() => {
		api.contact(ws.slug, id, projectId).then(
			answer => setContact(answer.contact),
			cause =>
				setContact(current =>
					cause instanceof ApiError && cause.status === 404
						? "missing"
						: current && typeof current === "object"
							? current
							: "failed"
				)
		);
		// The card does without them: an API older than this page gives none.
		api.deals(ws.slug, {project: projectId, contact: id}).then(answer => setDeals(answer.deals), () => {});
	}, [ws.slug, id, projectId]);
	useEffect(load, [load]);
	useIssuesChanged(load);

	const loadConversations = useCallback(
		(offset: number) =>
			api
				.conversations(ws.slug, {contact: id, project: projectId, offset})
				.then(({conversations, total}) => ({items: conversations, total})),
		[ws.slug, id, projectId]
	);

	const remove = async () => {
		try {
			await api.unlinkContact(ws.slug, projectId, id);
			router.replace(`/w/${ws.slug}/contacts?project=${projectId}`);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not remove the contact from the project.")), type: "error"});
		}
	};

	if (contact === null) {
		return (
			<div className={issue.skeleton} aria-busy="true" aria-label={t("Loading the contact")}>
				<Skeleton className={issue.skeletonTitle} />
				<Skeleton className={issue.skeletonBody} />
			</div>
		);
	}
	if (typeof contact === "string") {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{contact === "missing" ? t("Contact not found") : t("Could not load the contact")}</EmptyTitle>
					<EmptyDescription>
						{contact === "missing" ? t("It was deleted, or the link is wrong.") : t("The server did not respond. The contact has not changed.")}
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					{contact === "failed" ? <Button onClick={load}>{t("Try again")}</Button> : null}
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/contacts?project=${projectId}`} />}>
						{t("Back to contacts")}
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	const addresses: {channel: Channel; value: string}[] = [
		...(contact.email ? [{channel: "email" as const, value: contact.email}] : []),
		...contact.links,
	];

	return (
		<div className={issue.layout}>
			<article className={issue.main} aria-labelledby="contact-title">
				<nav className={issue.crumbs} aria-label={t("Path")}>
					<Link href={`/w/${ws.slug}/projects/${projectId}`}>
						<ProjectMark id={projectId} /> {project.name}
					</Link>
					<span aria-hidden="true">/</span>
					<Link href={`/w/${ws.slug}/contacts?project=${projectId}`}>{t("Contacts")}</Link>
					<a href="#properties" className={issue.jump}>{t("How to reach them")}</a>
				</nav>
				<div className={app.headerText}>
					<h1 id="contact-title" className={app.h1}>
						{contact.name}
					</h1>
					{contact.organization ? <p className={app.lead}>{contact.organization}</p> : null}
				</div>
				{contact.note ? <Markdown text={contact.note} /> : null}
				{deals.length ? (
					<section className={issue.section} aria-labelledby="deals-title">
						<h2 id="deals-title" className={issue.h2}>
							{t("Deals")}
						</h2>
						<DealRows deals={deals} />
					</section>
				) : null}
				<section className={issue.section} aria-labelledby="conversations-title">
					<div className={issue.sectionHeader}>
						<h2 id="conversations-title" className={issue.h2}>
							{t("Conversations")}
						</h2>
						<Button onClick={() => setWriting(true)}>
							<PlusIcon aria-hidden="true" strokeWidth={1.5} />
							{t("New conversation")}
						</Button>
					</div>
					<PagedList
						load={loadConversations}
						empty={<p className={issue.muted}>{t("No conversations with this contact yet.")}</p>}
					>
						{conversations => <ConversationList conversations={conversations} withContact={false} />}
					</PagedList>
				</section>
				<ClientIssues client={{contact, deal: null}} projectId={projectId} />
			</article>

			<aside id="properties" className={issue.side} aria-label={t("How to reach them")}>
				{addresses.length ? (
					<ul className={styles.addresses}>
						{addresses.map((address, index) => (
							<li key={index}>
								<ChannelMark channel={address.channel} label />
								<ChannelAddress {...address} />
							</li>
						))}
					</ul>
				) : (
					<p className={issue.muted}>{t("No email or social networks.")}</p>
				)}
				<p className={issue.facts}>
					{contact.creator.kind === "app" ? rich("Creator: {name} (agent). Created <time>{ago}</time>.", {name: contact.creator.name || t("member"), time: text => <time dateTime={contact.createdAt} title={formatDateTime(contact.createdAt)}>{text}</time>, ago: ago(contact.createdAt)}) : rich("Creator: {name}. Created <time>{ago}</time>.", {name: contact.creator.name || t("member"), time: text => <time dateTime={contact.createdAt} title={formatDateTime(contact.createdAt)}>{text}</time>, ago: ago(contact.createdAt)})}
				</p>
				<div className={styles.sideActions}>
					<Button variant="outline" size="sm" onClick={() => setEditing(true)}>
						{t("Edit")}
					</Button>
					<Confirm
						trigger={
							<Button variant="ghost" size="sm" className={issue.danger}>
								<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
								{t("Remove from project")}
							</Button>
						}
						title={t("Remove the contact “{name}” from the project?", {name: contact.name})}
						description={t("The conversations with them in this project will be deleted forever. The shared contact and the conversations in other projects will stay.")}
						action={t("Remove from project")}
						onConfirm={() => void remove()}
					/>
				</div>
			</aside>

			<ContactDialog projectId={projectId} contact={contact} open={editing} onClose={() => setEditing(false)} onSaved={setContact} />
			<NewConversation projectId={projectId} contact={contact} open={writing} onClose={() => setWriting(false)} />
		</div>
	);
}

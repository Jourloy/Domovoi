"use client";

import {useSearchParams} from "next/navigation";
import {PlusIcon, Trash2Icon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Badge, type BadgeProps} from "@jourloy/00/ui/badge";
import {Button} from "@jourloy/00/cast/button";
import {sheet} from "@jourloy/00/cast/figures";
import {Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList} from "@jourloy/00/ui/combobox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Select, SelectBox, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@jourloy/00/cast/select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {
	ApiError,
	api,
	errorText,
	type Contact,
	type Conversation,
	type ConversationResult,
	type ConversationState,
	type Direction,
	type Message,
	type MessageStatus,
} from "@/lib/api";
import {channelNames, channelOrder, channelText, type Channel} from "@/lib/channels";
import {preview, resultOf, results, stateNames, stateOrder, statusNames, statusOrder} from "@/lib/conversations";
import {ago, formatDateTime} from "@/lib/format";
import {t} from "@/lib/language";
import {fromLocalInput, toLocalInput} from "@/lib/videos";
import {ChannelAddress, ChannelMark} from "./channel";
import {ClientIssues} from "./client-issues";
import {Confirm} from "./confirm";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {TitleEditor} from "./issue-view";
import {MessageFileList, MessageFilesField, useMessageFiles} from "./message-files";
import {PageHeader} from "./page-header";
import {PagedList, SearchField, useSearch} from "./paged-list";
import {usePageProject, useWorkspace} from "./workspace";
import app from "./app.module.css";
import issue from "./issue.module.css";
import list from "./issues.module.css";
import styles from "./contacts.module.css";

const tones: Record<ConversationState, BadgeProps["variant"]> = {
	answered: "info",
	waiting: "secondary",
	failed: "destructive",
	draft: "warning",
	agreed: "success",
	declined: "secondary",
	no_reply: "secondary",
};

function StateBadge({state}: {state: ConversationState}) {
	return (
		<Badge variant={tones[state]} className={styles.badge}>
			{stateNames[state]}
		</Badge>
	);
}

function Ago({iso}: {iso: string}) {
	return (
		<time dateTime={iso} title={formatDateTime(iso)}>
			{ago(iso)}
		</time>
	);
}

export function ConversationList({conversations, withContact = true}: {conversations: Conversation[]; withContact?: boolean}) {
	const ws = useWorkspace();
	return (
		<ul {...sheet} className={styles.rows}>
			{conversations.map(item => (
				<li key={item.id} className={`${styles.row} ${styles.conversation} ${withContact ? "" : styles.short}`}>
					<ChannelMark channel={item.channel} label />
					<div className={styles.main}>
						<Link href={`/w/${ws.slug}/conversations/${item.id}`} className={styles.name}>
							{[withContact ? item.contact.name : null, item.subject || (withContact ? null : channelNames[item.channel])]
								.filter(Boolean)
								.join(" · ")}
						</Link>
						<span className={`${styles.quiet} ${styles.line}`}>{preview(item)}</span>
					</div>
					<span className={`${styles.quiet} ${styles.line} ${styles.project}`}>{item.project?.name}</span>
					<span className={`${styles.quiet} ${styles.times}`}>
						{item.sentAt ? (
							<span>
								{t("Sent")}{" "}<Ago iso={item.sentAt} />
							</span>
						) : null}
						{item.repliedAt ? (
							<span>
								{t("Replied")}{" "}<Ago iso={item.repliedAt} />
							</span>
						) : null}
					</span>
					<StateBadge state={item.state} />
				</li>
			))}
		</ul>
	);
}

export function ConversationsPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const router = useRouter();
	const params = useSearchParams();
	const {query, setQuery, q} = useSearch();
	const [creating, setCreating] = useState(false);
	const state = params.get("state") ?? "";
	const channel = params.get("channel") ?? "";
	const filtered = Boolean(q || state || channel);

	const load = useCallback(
		(offset: number) =>
			api
				.conversations(ws.slug, {q, state, channel, project: projectId, offset})
				.then(({conversations, total}) => ({items: conversations, total})),
		[ws.slug, q, state, channel, projectId]
	);
	const choose = (name: "state" | "channel", value: string) => {
		const next = new URLSearchParams(params);
		if (value) next.set(name, value);
		else next.delete(name);
		router.replace(`/w/${ws.slug}/conversations?${next}`);
	};

	return (
		<>
			<PageHeader
				title={t("Conversations")}
				description={t("Who you wrote to, when, and what they answered. Domovoi keeps the conversations; you send the emails and messages yourself.")}
				actions={
					<Button onClick={() => setCreating(true)}>
						<PlusIcon aria-hidden="true" strokeWidth={1.5} />
						{t("New conversation")}
					</Button>
				}
			/>
			<section className={list.view} aria-label={t("Conversations")}>
				<div className={list.toolbar}>
					<SearchField label={t("Contact, subject or text")} value={query} onChange={setQuery} />
					<SelectBox
						aria-label={t("State")}
						value={state}
						onChange={next => choose("state", next)}
						options={[
							{value: "", label: t("Any state")},
							...stateOrder.map(item => ({value: item, label: stateNames[item]})),
						]}
					/>
					<SelectBox
						aria-label={t("Channel")}
						value={channel}
						onChange={next => choose("channel", next)}
						options={[
							{value: "", label: t("Email and social")},
							...channelOrder.map(item => ({value: item, label: channelNames[item]})),
						]}
					/>
				</div>
				<PagedList
					load={load}
					empty={
						<Empty>
							<EmptyHeader>
								<EmptyTitle>{filtered ? t("Nothing found") : t("No conversations yet")}</EmptyTitle>
								<EmptyDescription>
									{filtered
										? t("Change the search or clear the filters.")
										: t("Log the first email. An agent can do it with the domovoi start-conversation command.")}
								</EmptyDescription>
							</EmptyHeader>
							{filtered ? null : (
								<EmptyContent>
									<Button onClick={() => setCreating(true)}>{t("Log an email")}</Button>
								</EmptyContent>
							)}
						</Empty>
					}
				>
					{conversations => <ConversationList conversations={conversations} />}
				</PagedList>
			</section>
			<NewConversation projectId={projectId} open={creating} onClose={() => setCreating(false)} />
		</>
	);
}

/** A message while it is written down; `at` is the value of the field of time, empty for now. */
type Draft = {direction: Direction; status: MessageStatus; body: string; at: string};
const newDraft: Draft = {direction: "out", status: "sent", body: "", at: ""};

/** A draft has no time, and an answer of the contact has no status. */
function messageOf({direction, status, body, at}: Draft) {
	const sentAt = direction === "out" && status === "draft" ? null : fromLocalInput(at);
	return {
		direction,
		body,
		...(direction === "out" ? {status} : {}),
		...(sentAt ? {sentAt} : {}),
	};
}

function MessageFields({
	value,
	onChange,
	files,
	contactId,
	stored = false,
	invalid = false,
}: {
	value: Draft;
	onChange: (value: Draft) => void;
	files: ReturnType<typeof useMessageFiles>;
	/** Whose issues may have a file for it. */
	contactId?: string;
	/** The message is written down already: whose it is does not change. */
	stored?: boolean;
	invalid?: boolean;
}) {
	const id = useId();
	const set = (change: Partial<Draft>) => onChange({...value, ...change});
	const out = value.direction === "out";
	return (
		<>
			{stored ? null : (
				<div className={app.chips} role="group" aria-label={t("Who wrote")}>
					<Button
						type="button"
						variant={out ? "default" : "outline"}
						aria-pressed={out}
						onClick={() => set({direction: "out"})}
					>
						{t("We wrote")}
					</Button>
					<Button
						type="button"
						variant={out ? "outline" : "default"}
						aria-pressed={!out}
						onClick={() => set({direction: "in"})}
					>
						{t("They replied")}
					</Button>
				</div>
			)}
			<Field>
				<FieldLabel htmlFor={`${id}-body`}>{t("Text")}</FieldLabel>
				<Textarea
					id={`${id}-body`}
					rows={8}
					value={value.body}
					maxLength={50_000}
					aria-invalid={invalid || undefined}
					placeholder={out ? t("The whole email or message, as you sent it.") : t("The whole reply, as it arrived.")}
					onChange={event => set({body: event.target.value})}
				/>
			</Field>
			<MessageFilesField files={files} contactId={contactId} />
			<div className={styles.pair}>
				{out ? (
					<Field>
						<FieldLabel htmlFor={`${id}-status`}>{t("Status")}</FieldLabel>
						<SelectBox
							id={`${id}-status`}
							value={value.status}
							onChange={next => set({status: next})}
							options={statusOrder.map(status => ({value: status, label: statusNames[status]}))}
						/>
					</Field>
				) : null}
				{out && value.status === "draft" ? null : (
					<Field>
						<FieldLabel htmlFor={`${id}-at`}>{stored ? t("When") : t("When, if not now")}</FieldLabel>
						<Input
							id={`${id}-at`}
							type="datetime-local"
							value={value.at}
							onChange={event => set({at: event.target.value})}
						/>
					</Field>
				)}
			</div>
		</>
	);
}

export function ContactPicker({id, projectId, value, onChange}: {
	id: string;
	projectId: string;
	value: Contact | null;
	onChange: (contact: Contact | null) => void;
}) {
	const ws = useWorkspace();
	const {query, setQuery, q} = useSearch();
	const [found, setFound] = useState<Contact[] | null>(null);
	useEffect(() => {
		let current = true;
		api.contacts(ws.slug, projectId, q).then(
			({contacts}) => {
				if (current) setFound(contacts);
			},
			() => {
				if (current) setFound([]);
			}
		);
		return () => {
			current = false;
		};
	}, [ws.slug, projectId, q]);

	return (
		<Combobox
			items={found ?? []}
			// The API has looked already.
			filter={null}
			value={value}
			onValueChange={onChange}
			inputValue={query}
			onInputValueChange={setQuery}
			itemToStringLabel={(contact: Contact) => contact.name}
			isItemEqualToValue={(a: Contact, b: Contact) => a.id === b.id}
		>
			<ComboboxInput id={id} placeholder={t("Name, company or email")} triggerLabel={t("Open list")} />
			<ComboboxContent>
				<ComboboxEmpty>{found ? t("No such contact. Create it in Contacts.") : t("Loading contacts")}</ComboboxEmpty>
				<ComboboxList>
					{(contact: Contact) => (
						<ComboboxItem key={contact.id} value={contact}>
							{[contact.name, contact.organization].filter(Boolean).join(" · ")}
						</ComboboxItem>
					)}
				</ComboboxList>
			</ComboboxContent>
		</Combobox>
	);
}

/** The address of a contact in a channel, when it is known. */
function addressOf(contact: Contact | null, channel: Channel): string | null {
	if (!contact) return null;
	return channel === "email" ? contact.email : (contact.links.find(link => link.channel === channel)?.value ?? null);
}

const firstChannel = (contact: Contact | null): Channel =>
	channelOrder.find(channel => addressOf(contact, channel)) ?? "email";

export function NewConversation({
	contact,
	dealId,
	projectId,
	open,
	onClose,
}: {
	/** Without it the dialog asks for the contact. */
	contact?: Contact;
	/** The deal it is about. */
	dealId?: string;
	projectId: string;
	open: boolean;
	onClose: () => void;
}) {
	return (
		<Dialog open={open} onOpenChange={next => (next ? null : onClose())}>
			<DialogContent closeLabel={t("Close")} className={app.createDialog}>
				{open ? <NewConversationForm contact={contact} dealId={dealId} projectId={projectId} onClose={onClose} /> : null}
			</DialogContent>
		</Dialog>
	);
}

function NewConversationForm({contact: fixed, dealId, projectId, onClose}: {contact?: Contact; dealId?: string; projectId: string; onClose: () => void}) {
	const ws = useWorkspace();
	const router = useRouter();
	const id = useId();
	const [contact, setContact] = useState<Contact | null>(fixed ?? null);
	const [channel, setChannel] = useState<Channel>(firstChannel(contact));
	const [subject, setSubject] = useState("");
	const [message, setMessage] = useState(newDraft);
	const files = useMessageFiles();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!contact) {
			setError("Choose a contact.");
			return;
		}
		if (!message.body.trim()) {
			setError(t("Enter the message text."));
			return;
		}
		if (files.drafts.trouble) {
			setError(files.drafts.trouble);
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const {conversation} = await api.createConversation(ws.slug, {
				contactId: contact.id,
				dealId,
				channel,
				subject,
				projectId,
				message: {...messageOf(message), files: files.ids()},
			});
			announceIssuesChanged();
			onClose();
			router.push(`/w/${ws.slug}/conversations/${conversation.id}`);
		} catch (cause) {
			setError(errorText(cause, t("Could not save the conversation. Try again.")));
			setBusy(false);
		}
	};

	return (
		<form onSubmit={submit} className={app.createForm} noValidate>
			<DialogHeader>
				<DialogTitle>{fixed ? t("New conversation: {name}", {name: fixed.name}) : t("New conversation")}</DialogTitle>
				<DialogDescription>{t("Domovoi does not send anything: it keeps what you sent yourself.")}</DialogDescription>
			</DialogHeader>
			{fixed ? null : (
				<Field>
					<FieldLabel htmlFor={`${id}-contact`}>{t("Contact")}</FieldLabel>
					<ContactPicker
						projectId={projectId}
						id={`${id}-contact`}
						value={contact}
						onChange={next => {
							setContact(next);
							if (next) setChannel(firstChannel(next));
						}}
					/>
				</Field>
			)}
			<Field>
				<FieldLabel htmlFor={`${id}-channel`}>{t("Channel")}</FieldLabel>
				<SelectBox
					id={`${id}-channel`}
					value={channel}
					onChange={setChannel}
					options={channelOrder.map(item => {
						const address = addressOf(contact, item);
						return {value: item, label: address ? `${channelNames[item]}: ${channelText(address)}` : channelNames[item]};
					})}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-subject`}>{t("Subject")}</FieldLabel>
				<Input id={`${id}-subject`} value={subject} maxLength={255} onChange={event => setSubject(event.target.value)} />
			</Field>
			<MessageFields value={message} onChange={setMessage} files={files} contactId={contact?.id} invalid={Boolean(error) && !message.body.trim()} />
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onClose}>
					{t("Cancel")}
				</Button>
				<Button type="submit" disabled={busy || files.drafts.uploading} aria-busy={busy || undefined}>
					{files.drafts.uploading ? t("Uploading files") : t("Save conversation")}
				</Button>
			</DialogFooter>
		</form>
	);
}

type Loaded = {conversation: Conversation; messages: Message[]; contact: Contact};

export function ConversationPage({id}: {id: string}) {
	const ws = useWorkspace();
	const router = useRouter();
	const [state, setState] = useState<Loaded | "loading" | "missing" | "failed">("loading");
	const projectId = typeof state === "object" ? state.conversation.project?.id : undefined;
	usePageProject(projectId);
	const back = projectId ? `/w/${ws.slug}/conversations?project=${projectId}` : `/w/${ws.slug}/projects`;

	const load = useCallback(async () => {
		try {
			const thread = await api.conversation(ws.slug, id);
			const {contact} = await api.contact(ws.slug, thread.conversation.contact.id, thread.conversation.project?.id);
			setState({...thread, contact});
		} catch (cause) {
			setState(current =>
				cause instanceof ApiError && cause.status === 404 ? "missing" : typeof current === "object" ? current : "failed"
			);
		}
	}, [ws.slug, id]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);

	const patch = async (change: Parameters<typeof api.updateConversation>[2]) => {
		try {
			const {conversation} = await api.updateConversation(ws.slug, id, change);
			setState(current => (typeof current === "object" ? {...current, conversation} : current));
			return true;
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not change the conversation.")), type: "error"});
			return false;
		}
	};
	const remove = async () => {
		try {
			await api.deleteConversation(ws.slug, id);
			router.replace(back);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not delete the conversation.")), type: "error"});
		}
	};

	if (state === "loading") {
		return (
			<div className={issue.skeleton} aria-busy="true" aria-label={t("Loading conversation")}>
				<Skeleton className={issue.skeletonTitle} />
				<Skeleton className={issue.skeletonBody} />
			</div>
		);
	}
	if (state === "missing" || state === "failed") {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{state === "missing" ? t("Conversation not found") : t("Could not load the conversation")}</EmptyTitle>
					<EmptyDescription>
						{state === "missing" ? t("It was deleted, or the link is wrong.") : t("The service did not respond. The conversation has not changed.")}
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					{state === "failed" ? <Button onClick={() => void load()}>{t("Try again")}</Button> : null}
					<Button variant="outline" nativeButton={false} render={<Link href={back} />}>
						{t("Go to projects")}
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	const {conversation, messages, contact} = state;
	const address = addressOf(contact, conversation.channel);
	const result = resultOf(conversation.state);
	const outcomes = [
		{value: "", label: t("Ongoing")},
		...results.map(value => ({value: value as string, label: stateNames[value]})),
	];

	return (
		<div className={issue.layout}>
			<article className={issue.main} aria-labelledby="issue-title">
				<nav className={issue.crumbs} aria-label={t("Breadcrumbs")}>
					<Link href={back}>{projectId ? t("Conversations") : t("Projects")}</Link>
					<a href="#properties" className={issue.jump}>{t("Details")}</a>
				</nav>
				<TitleEditor
					label={t("Conversation subject")}
					title={conversation.subject}
					fallback={`${contact.name}, ${channelNames[conversation.channel]}`}
					onSave={subject => patch({subject})}
				/>
				{messages.length ? (
					<ul className={styles.messages} aria-label={t("Messages")}>
						{messages.map(message => (
							<MessageItem key={message.id} message={message} contact={contact} onChanged={load} />
						))}
					</ul>
				) : (
					<p className={issue.muted}>{t("No messages.")}</p>
				)}
				<NewMessage conversationId={conversation.id} contactId={contact.id} onChanged={load} />
				<ClientIssues client={{contact, deal: conversation.deal ?? null}} projectId={projectId ?? null} />
			</article>

			<aside id="properties" className={issue.side} aria-label={t("Conversation details")}>
				<StateBadge state={conversation.state} />
				<dl className={issue.props}>
					<dt>{t("Contact")}</dt>
					<dd className={styles.value}>
						{projectId ? <Link href={`/w/${ws.slug}/contacts/${contact.id}?project=${projectId}`}>{contact.name}</Link> : contact.name}
					</dd>
					<dt>{channelNames[conversation.channel]}</dt>
					<dd className={`${styles.value} ${styles.address}`}>
						<ChannelMark channel={conversation.channel} />
						{address ? <ChannelAddress channel={conversation.channel} value={address} /> : <span>{t("No address")}</span>}
					</dd>
					<dt>{t("Project")}</dt>
					<dd className={styles.value}>
						{conversation.project ? (
							<Link href={`/w/${ws.slug}/projects/${conversation.project.id}`}>{conversation.project.name}</Link>
						) : t("No project")}
					</dd>
					{conversation.deal ? (
						<>
							<dt>{t("Deal")}</dt>
							<dd className={styles.value}>
								<Link href={`/w/${ws.slug}/deal/${conversation.deal.identifier}`}>{conversation.deal.title}</Link>
							</dd>
						</>
					) : null}
					<dt>{t("Outcome")}</dt>
					<dd>
						<Select
							items={outcomes}
							value={result ?? ""}
							onValueChange={value => void patch({result: (value || null) as ConversationResult | null})}
						>
							<SelectTrigger size="sm" aria-label={t("Conversation outcome")}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent alignItemWithTrigger={false}>
								{outcomes.map(item => (
									<SelectItem key={item.value} value={item.value}>
										{item.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</dd>
					{conversation.sentAt ? (
						<>
							<dt>{t("Sent")}</dt>
							<dd className={styles.value}>{formatDateTime(conversation.sentAt)}</dd>
						</>
					) : null}
					{conversation.repliedAt ? (
						<>
							<dt>{t("Replied")}</dt>
							<dd className={styles.value}>{formatDateTime(conversation.repliedAt)}</dd>
						</>
					) : null}
				</dl>
				<Confirm
					trigger={
						<Button variant="ghost" size="sm" className={issue.danger}>
							<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
							{t("Delete conversation")}
						</Button>
					}
					title={t("Delete conversation?")}
					description={t("All its messages will be deleted for good. The contact will stay.")}
					action={t("Delete conversation")}
					onConfirm={() => void remove()}
				/>
			</aside>
		</div>
	);
}

function NewMessage({conversationId, contactId, onChanged}: {conversationId: string; contactId: string; onChanged: () => Promise<void>}) {
	const ws = useWorkspace();
	const [message, setMessage] = useState(newDraft);
	const files = useMessageFiles();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!message.body.trim()) {
			setError(t("Enter the message text."));
			return;
		}
		if (files.drafts.trouble) {
			setError(files.drafts.trouble);
			return;
		}
		setBusy(true);
		setError(null);
		try {
			await api.addMessage(ws.slug, conversationId, {...messageOf(message), files: files.ids()});
			setMessage(newDraft);
			files.clear();
			await onChanged();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the message. Try again.")));
		} finally {
			setBusy(false);
		}
	};

	return (
		<section className={issue.section} aria-labelledby="new-message-title">
			<h2 id="new-message-title" className={issue.h2}>
				{t("Log a message")}
			</h2>
			<form onSubmit={submit} className={styles.newMessage} noValidate>
				<MessageFields value={message} onChange={setMessage} files={files} contactId={contactId} invalid={Boolean(error) && !message.body.trim()} />
				{error ? <FieldError>{error}</FieldError> : null}
				<div className={issue.formActions}>
					<Button type="submit" disabled={busy || files.drafts.uploading} aria-busy={busy || undefined}>
						{files.drafts.uploading ? t("Uploading files") : t("Save message")}
					</Button>
				</div>
			</form>
		</section>
	);
}

function MessageItem({message, contact, onChanged}: {message: Message; contact: Contact; onChanged: () => Promise<void>}) {
	const ws = useWorkspace();
	const [editing, setEditing] = useState(false);
	const out = message.direction === "out";
	const unsent = message.status === "draft";
	const change = async (patch: Parameters<typeof api.updateMessage>[2]) => {
		try {
			await api.updateMessage(ws.slug, message.id, patch);
			setEditing(false);
			await onChanged();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not change the message.")), type: "error"});
		}
	};
	const remove = async () => {
		try {
			await api.deleteMessage(ws.slug, message.id);
			await onChanged();
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not delete the message.")), type: "error"});
		}
	};
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(message.body);
			toast.add({title: t("Text copied")});
		} catch {
			toast.add({title: t("The browser blocked copying. Select the text and copy it manually."), type: "error"});
		}
	};

	if (editing) {
		return (
			<li {...sheet} className={`${styles.message} ${out ? styles.out : styles.in}`}>
				<MessageEditor message={message} contactId={contact.id} onSave={change} onCancel={() => setEditing(false)} />
			</li>
		);
	}

	return (
		<li {...sheet} className={`${styles.message} ${out ? styles.out : styles.in}`}>
			<div className={styles.messageHead}>
				<strong>{out ? t("Us") : contact.name}</strong>
				{message.sentAt ? <span className={styles.quiet}>{formatDateTime(message.sentAt)}</span> : null}
				{unsent ? <Badge variant="warning">{statusNames.draft}</Badge> : null}
				<span className={`${styles.quiet} ${styles.author}`}>
					{message.author.kind === "app" ? message.editedAt ? t("Logged by {name} (agent), edited", {name: message.author.name || t("a member")}) : t("Logged by {name} (agent)", {name: message.author.name || t("a member")}) : message.editedAt ? t("Logged by {name}, edited", {name: message.author.name || t("a member")}) : t("Logged by {name}", {name: message.author.name || t("a member")})}
				</span>
			</div>
			<p className={styles.body}>{message.body}</p>
			{message.files?.length ? <MessageFileList files={message.files} /> : null}
			<div className={styles.messageFoot}>
				{unsent ? (
					<>
						<Button variant="outline" size="sm" onClick={() => void copy()}>
							{t("Copy")}
						</Button>
						<Button size="sm" onClick={() => void change({status: "sent"})}>
							{t("Mark as sent")}
						</Button>
					</>
				) : message.status ? (
					<Select
						items={statusOrder.map(value => ({value, label: statusNames[value]}))}
						value={message.status}
						onValueChange={status => status && status !== message.status && void change({status})}
					>
						<SelectTrigger size="sm" className={styles.status} aria-label={t("Message status")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent alignItemWithTrigger={false}>
							{statusOrder.map(status => (
								<SelectItem key={status} value={status}>
									{statusNames[status]}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : null}
				<Button
					variant="ghost"
					size="sm"
					onClick={() => setEditing(true)}
				>
					{t("Edit")}
				</Button>
				<Confirm
					trigger={
						<Button variant="ghost" size="sm">
							{t("Delete")}
						</Button>
					}
					title={t("Delete message?")}
					description={t("It will be removed from the conversation for good.")}
					action={t("Delete")}
					onConfirm={() => void remove()}
				/>
			</div>
		</li>
	);
}

function MessageEditor({message, contactId, onSave, onCancel}: {
	message: Message;
	contactId: string;
	onSave: (patch: Parameters<typeof api.updateMessage>[2]) => Promise<void>;
	onCancel: () => void;
}) {
	const savedAt = toLocalInput(message.sentAt);
	const [draft, setDraft] = useState<Draft>({direction: message.direction, status: message.status ?? "sent", body: message.body, at: savedAt});
	const files = useMessageFiles(message.files);
	const {uploading, trouble} = files.drafts;
	return (
		<form
			className={styles.newMessage}
			noValidate
			onSubmit={event => {
				event.preventDefault();
				const {body, status, sentAt} = messageOf(draft);
				// The field knows no seconds: a time nobody touched stays as it was.
				void onSave({body, status, ...(draft.at === savedAt ? {} : {sentAt}), files: files.ids()});
			}}
		>
			<MessageFields stored value={draft} onChange={setDraft} files={files} contactId={contactId} />
			{trouble ? <FieldError>{trouble}</FieldError> : null}
			<div className={issue.formActions}>
				<Button type="submit" disabled={uploading || Boolean(trouble)}>{uploading ? t("Uploading files") : t("Save")}</Button>
				<Button type="button" variant="outline" onClick={onCancel}>
					{t("Cancel")}
				</Button>
			</div>
		</form>
	);
}

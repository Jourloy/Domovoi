"use client";

import {ArrowDownIcon, ArrowUpIcon, FileIcon, PencilIcon, PlusIcon, SendIcon, UploadIcon, XIcon} from "lucide-react";
import {Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode} from "react";
import {Badge, type BadgeProps} from "@jourloy/00/ui/badge";
import {Button} from "@/components/cast/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/cast/dialog";
import {Field, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {NativeSelect, NativeSelectOption} from "@jourloy/00/ui/native-select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Switch} from "@jourloy/00/ui/switch";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {sheet} from "@/components/cast/figures";
import {Link, useRouter} from "@/components/navigation";
import {
	api,
	errorText,
	type Attachment,
	type MediaKind,
	type Post,
	type PostAction,
	type PostComment,
	type PostContent,
	type PostInput,
	type PostStage,
	type PostTarget,
} from "@/lib/api";
import {count, fileSize, formatDateTime} from "@/lib/format";
import {perLanguage, rich, t} from "@/lib/language";
import {
	BUTTON_ROWS,
	MEDIA_LIMIT,
	POLL_OPTIONS,
	ROW_BUTTONS,
	canEdit,
	mediaKindNames,
	mediaKindOf,
	postActions,
	postStageNames,
	reactionLabel,
	readPostHtml,
	safeLink,
	targetStateNames,
	textLimit,
	type PostNode,
} from "@/lib/posts";
import {fromLocalInput, toLocalInput} from "@/lib/videos";
import {useAddAttachment, useAttachments} from "./attachments";
import {Confirm} from "./confirm";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {channelName, useTelegram} from "./telegram-channels";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import issue from "./issue.module.css";
import styles from "./posts.module.css";

const stageTones: Record<PostStage, BadgeProps["variant"]> = {
	draft: "secondary",
	review: "warning",
	scheduled: "info",
	published: "success",
	failed: "destructive",
};

/** When the post goes out, or went out. */
export function postTime(post: Pick<Post, "stage" | "publishAt" | "targets">) {
	const sent = post.targets.flatMap(target => (target.sentAt ? [target.sentAt] : [])).sort()[0];
	if (post.stage === "published" && sent) return t("Published {dateTime}", {dateTime: formatDateTime(sent)});
	return post.publishAt ? t("Goes out {dateTime}", {dateTime: formatDateTime(post.publishAt)}) : t("Goes out as soon as it is accepted");
}

const actionNames: Record<PostAction, string> = {
	get submit() { return t("Send for review"); },
	get approve() { return t("Accept"); },
	get return() { return t("Return to draft"); },
	get retry() { return t("Retry publishing"); },
	get unpublish() { return t("Unpublish"); },
};

/** The post of an issue: how it looks in the channel, where it went, what can be done with it, and its editor. */
export function PostPanel({identifier}: {identifier: string}) {
	const ws = useWorkspace();
	const [post, setPost] = useState<Post | "loading" | "failed">("loading");
	const [editing, setEditing] = useState(false);

	const load = useCallback(async () => {
		try {
			setPost(await api.post(ws.slug, identifier));
		} catch {
			setPost(current => (typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, identifier]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load, identifier);

	const changed = (next: Post) => {
		setPost(next);
		announceIssuesChanged();
	};

	if (post === "loading") return <Skeleton className={issue.skeletonBody} aria-label={t("Loading post")} />;
	if (post === "failed") {
		return (
			<section className={issue.section} aria-labelledby="post-title">
				<h2 id="post-title" className={issue.h2}>
					{t("Telegram post")}
				</h2>
				<p className={issue.muted}>{t("Could not load the post.")}</p>
				<div>
					<Button variant="outline" onClick={() => void load()}>
						{t("Try again")}
					</Button>
				</div>
			</section>
		);
	}

	const human = ws.isHuman;
	const out = post.stage === "scheduled" || post.stage === "published" || post.stage === "failed";
	return (
		<section className={issue.section} aria-labelledby="post-title" id="post">
			<div className={issue.sectionHeader}>
				<h2 id="post-title" className={issue.h2}>
					{t("Telegram post")}
				</h2>
				<Badge variant={stageTones[post.stage]}>{postStageNames[post.stage]}</Badge>
			</div>
			<p className={issue.muted}>
				{postTime(post)}.
				{post.approvedBy && post.approvedAt ? t(" Accepted by {name}, {dateTime}.", {name: post.approvedBy.name || t("a member"), dateTime: formatDateTime(post.approvedAt)}) : ""}
				{post.selfPublish && !out ? t(" An agent can publish this post without review.") : ""}
			</p>
			<PostActions post={post} onChange={changed} />
			{post.targets.length ? (
				<ul className={styles.targets} aria-label={t("Post channels")}>
					{post.targets.map(target => (
						<li key={target.channelId}>
							<span className={styles.targetName}>{target.title || (target.username ? "@" + target.username : t("Channel"))}</span>
							{out ? <Badge variant={target.state === "failed" ? "destructive" : target.state === "sent" ? "success" : "secondary"}>{targetStateNames[target.state]}</Badge> : null}
							{target.url ? (
								<a href={target.url} target="_blank" rel="noopener noreferrer">
									{t("Open message")}
								</a>
							) : null}
							{target.sentAt ? <span className={app.muted}>{formatDateTime(target.sentAt)}</span> : null}
							{target.sentAt ? <TargetNumbers target={target} /> : null}
							{target.editPending ? <span className={app.muted}>{t("The edit has not reached Telegram yet")}</span> : null}
							{target.error ? <span className={styles.error}>{target.error}</span> : null}
						</li>
					))}
				</ul>
			) : (
				<p className={issue.muted}>{t("No channels selected.")}</p>
			)}
			{post.targets.some(target => target.comments > 0) ? <PostComments post={post} /> : null}
			{editing ? (
				<PostEditor post={post} onSaved={changed} onClose={() => setEditing(false)} />
			) : (
				<>
					<PostPreview content={post.content} channel={post.targets[0]?.title} publishAt={post.publishAt} />
					<div className={styles.actions}>
						{canEdit(post.stage, human, post.selfPublish) ? (
							<Button variant="outline" onClick={() => setEditing(true)}>
								<PencilIcon aria-hidden="true" strokeWidth={1.5} />
								{t("Edit post")}
							</Button>
						) : (
							<p className={issue.muted}>{t("The post is accepted: only a person can change it.")}</p>
						)}
						<RepeatPost identifier={identifier} />
						{human && !post.targets.some(target => ["sent", "sending", "deleting"].includes(target.state)) ? (
							<Confirm
								trigger={<Button variant="ghost">{t("Remove post")}</Button>}
								title={t("Remove the post from the issue?")}
								description={t("The text, settings and channels of the post will be deleted. The issue, its description and files will stay.")}
								action={t("Remove")}
								onConfirm={() =>
									void api
										.deletePost(ws.slug, identifier)
										.then(() => announceIssuesChanged())
										.catch(cause => toast.add({title: errorText(cause, t("Could not remove the post.")), type: "error"}))
								}
							/>
						) : null}
					</div>
				</>
			)}
		</section>
	);
}

function PostActions({post, onChange}: {post: Post; onChange: (post: Post) => void}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	const [approving, setApproving] = useState(false);
	const sent = post.targets.some(target => target.state === "sent");
	const actions = postActions(post.stage, ws.isHuman, sent, post.selfPublish);
	const act = async (action: PostAction, publishAt?: string | null) => {
		setBusy(true);
		try {
			onChange(await api.postAction(ws.slug, post.identifier, action, publishAt));
			return true;
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not change the post stage.")), type: "error"});
			return false;
		} finally {
			setBusy(false);
		}
	};
	if (!actions.length) return null;
	return (
		<div className={styles.actions}>
			{actions.map((action, index) =>
				action === "approve" ? (
					<Button key={action} disabled={busy} onClick={() => setApproving(true)}>
						<SendIcon aria-hidden="true" strokeWidth={1.5} />
						{actionNames[action]}
					</Button>
				) : action === "unpublish" ? (
					<Confirm
						key={action}
						trigger={
							<Button variant="outline" disabled={busy}>
								{actionNames[action]}
							</Button>
						}
						title={t("Unpublish the post?")}
						description={t("The bot will delete the post from the channels, and the post will return to draft.")}
						action={t("Unpublish")}
						onConfirm={() => void act(action)}
					/>
				) : (
					<Button
						key={action}
						variant={index === 0 && action !== "return" ? "default" : "outline"}
						disabled={busy}
						aria-busy={busy || undefined}
						onClick={() => void act(action)}
					>
						{actionNames[action]}
					</Button>
				)
			)}
			{approving ? (
				<ApproveDialog
					post={post}
					busy={busy}
					onClose={() => setApproving(false)}
					onApprove={async publishAt => {
						if (await act("approve", publishAt)) setApproving(false);
					}}
				/>
			) : null}
		</div>
	);
}

/** What Telegram told about the post in a channel: reactions by emoji and the number of comments. */
function TargetNumbers({target}: {target: PostTarget}) {
	const reactions = Object.entries(target.reactions).sort(([, a], [, b]) => b - a);
	const parts = reactions.map(([reaction, number]) => `${reactionLabel(reaction)} ${number}`);
	if (target.comments) parts.push(count(target.comments, ["comment", "comments"]));
	return <span className={app.muted}>{parts.length ? parts.join(" · ") : t("No reactions or comments yet")}</span>;
}

/** A new issue with a draft of the same post: for another day, another channel or a new version of the text. */
function RepeatPost({identifier}: {identifier: string}) {
	const ws = useWorkspace();
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const repeat = async () => {
		setBusy(true);
		try {
			const made = await api.repeatPost(ws.slug, identifier);
			announceIssuesChanged();
			router.push(`/w/${ws.slug}/issue/${made.identifier}`);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not repeat the post.")), type: "error"});
			setBusy(false);
		}
	};
	return (
		<Button variant="ghost" disabled={busy} aria-busy={busy || undefined} onClick={() => void repeat()}>
			{t("Repeat in a new issue")}
		</Button>
	);
}

/** What subscribers wrote under the post in the channels' discussion groups. Shown as plain text: their words. */
function PostComments({post}: {post: Post}) {
	const ws = useWorkspace();
	const [comments, setComments] = useState<PostComment[] | "loading" | "failed">("loading");
	const load = useCallback(async () => {
		try {
			setComments((await api.postComments(ws.slug, post.identifier)).comments);
		} catch {
			setComments(current => (typeof current === "object" ? current : "failed"));
		}
	}, [ws.slug, post.identifier]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load, post.identifier);
	const channels = post.targets.length > 1;
	const channel = (id: string) => post.targets.find(target => target.channelId === id)?.title || t("Channel");
	return (
		<div className={styles.comments}>
			<h3 className={app.rowName}>{t("Subscriber comments")}</h3>
			{comments === "loading" ? (
				<Skeleton className={issue.skeletonBody} aria-label={t("Loading comments")} />
			) : comments === "failed" ? (
				<p className={issue.muted}>{t("Could not load the comments.")}</p>
			) : comments.length ? (
				<ul aria-label={t("Subscriber comments")}>
					{comments.map(comment => (
						<li key={`${comment.channelId}-${comment.messageId}`} className={comment.replyTo ? styles.reply : undefined}>
							<span className={styles.commentHead}>
								<span className={styles.targetName}>{comment.author || t("No name")}</span>
								<span className={app.muted}>
									{channels ? `${channel(comment.channelId)}, ` : ""}
									{formatDateTime(comment.sentAt)}
									{comment.editedAt ? t(", edited") : ""}
								</span>
							</span>
							<span className={styles.commentText}>{comment.text || t("No text: a sticker, file or poll")}</span>
						</li>
					))}
				</ul>
			) : (
				<p className={issue.muted}>{t("No comments yet.")}</p>
			)}
		</div>
	);
}

function ApproveDialog({
	post,
	busy,
	onClose,
	onApprove,
}: {
	post: Post;
	busy: boolean;
	onClose: () => void;
	onApprove: (publishAt: string | null) => void;
}) {
	const id = useId();
	const [when, setWhen] = useState(toLocalInput(post.publishAt));
	return (
		<Dialog open onOpenChange={open => (open ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<form
					className={app.createForm}
					onSubmit={event => {
						event.preventDefault();
						onApprove(fromLocalInput(when));
					}}
				>
					<DialogHeader>
						<DialogTitle>{t("Accept post")}</DialogTitle>
						<DialogDescription>
							{t("The bot publishes the post to the chosen channels at this time. With no time, or a time in the past, the post goes out right away.")}
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={id}>{t("When to publish")}</FieldLabel>
						<Input id={id} type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} />
					</Field>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							{t("Cancel")}
						</Button>
						<Button type="submit" disabled={busy} aria-busy={busy || undefined}>
							{when ? t("Schedule##verb") : t("Publish now")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

const spoilerKinds: MediaKind[] = ["photo", "video", "animation"];

function PostEditor({post, onSaved, onClose}: {post: Post; onSaved: (post: Post) => void; onClose: () => void}) {
	const ws = useWorkspace();
	const id = useId();
	const files = useAttachments() ?? [];
	const addAttachment = useAddAttachment();
	const {setup} = useTelegram();
	const published = post.stage === "published";
	const [content, setContent] = useState<PostContent>(post.content);
	const [channelIds, setChannelIds] = useState(() => post.targets.map(target => target.channelId));
	const [when, setWhen] = useState(toLocalInput(post.publishAt));
	const [autopublish, setAutopublish] = useState(post.autopublish);
	const [busy, setBusy] = useState(false);
	const [uploading, setUploading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const upload = useRef<HTMLInputElement>(null);
	/** Someone else changed the post while it was edited here. */
	const [seen] = useState(post.updatedAt);

	const text = readPostHtml(content.text);
	const limit = textLimit(content);
	const textTrouble = text.error
		? t("Use Telegram HTML: b, i, u, s, a, code, pre, blockquote, tg-spoiler, tg-emoji. Write <, > and & as &lt;, &gt; and &amp;.")
		: text.length > limit
			? content.media.length
				? t("Shorten the media caption to {limit} characters.", {limit})
				: t("Shorten the post text to {limit} characters.", {limit})
			: null;
	const change = (part: Partial<PostContent>) => setContent(current => ({...current, ...part}));
	const fileOf = (attachmentId: string) => files.find(file => file.id === attachmentId);
	const unused = files.filter(file => !content.media.some(item => item.attachmentId === file.id));
	const media = (index: number, part: Partial<PostContent["media"][number]>) =>
		change({media: content.media.map((item, at) => (at === index ? {...item, ...part} : item))});
	const move = (index: number, by: number) => {
		const next = [...content.media];
		[next[index], next[index + by]] = [next[index + by], next[index]];
		change({media: next});
	};
	const append = (file: Attachment) =>
		setContent(current =>
			current.media.length >= MEDIA_LIMIT
				? current
				: {...current, media: [...current.media, {attachmentId: file.id, kind: mediaKindOf(file.contentType), spoiler: false}]}
		);

	const send = async (picked: File[]) => {
		setUploading(true);
		setError(null);
		try {
			for (const file of picked) {
				const {attachment} = await api.uploadAttachment(ws.slug, post.identifier, file, () => {}, new AbortController().signal);
				addAttachment(attachment);
				if (!published) append(attachment);
			}
		} catch (cause) {
			setError(errorText(cause, t("Could not upload the file. Try again.")));
		} finally {
			setUploading(false);
		}
	};

	const save = async () => {
		if (textTrouble) return;
		setBusy(true);
		setError(null);
		const sameChannels =
			channelIds.length === post.targets.length && channelIds.every(channel => post.targets.some(target => target.channelId === channel));
		const publishAt = fromLocalInput(when);
		const input: PostInput = published
			? {content: {text: content.text, buttons: content.buttons, media: content.media}}
			: {
					content,
					...(sameChannels ? {} : {channelIds}),
					...(publishAt === post.publishAt ? {} : {publishAt}),
					...(ws.isHuman && autopublish !== post.autopublish ? {autopublish} : {}),
				};
		try {
			onSaved(await api.savePost(ws.slug, post.identifier, input));
			toast.add({title: published ? t("Post saved, updating the messages in the channels") : t("Post saved")});
			onClose();
		} catch (cause) {
			setError(errorText(cause, t("Could not save the post.")));
		} finally {
			setBusy(false);
		}
	};

	const poll = content.poll;
	const setPoll = (part: Partial<NonNullable<PostContent["poll"]>>) => poll && change({poll: {...poll, ...part}});
	const buttons = content.buttons;
	const setButtons = (next: PostContent["buttons"]) => change({buttons: next});
	const channels = setup?.channels ?? [];

	return (
		<div className={styles.layout}>
			<div className={styles.editor}>
				{post.updatedAt !== seen ? (
					<p className={styles.error} role="status">
						{t("The post changed while you were editing it. Saving will replace those changes.")}
					</p>
				) : null}
				{published ? (
					<p className={issue.muted}>
						{t("The post is already in the channels: you can edit the text and buttons, and replace files with files of the same type. To change anything else, unpublish it first.")}
					</p>
				) : null}

				<div className={styles.part}>
					<Field>
						<FieldLabel htmlFor={`${id}-text`}>{content.media.length ? t("Media caption") : t("Text")}</FieldLabel>
						<Textarea
							id={`${id}-text`}
							value={content.text}
							rows={10}
							autoFocus
							placeholder={t("Post text")}
							onChange={event => change({text: event.target.value})}
							onKeyDown={event => {
								if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
							}}
						/>
					</Field>
					<p className={styles.counter} data-over={text.length > limit || undefined}>
						{t("{length} of {limit}", {length: text.length, limit})}
					</p>
					{textTrouble ? <FieldError>{textTrouble}</FieldError> : null}
					<p className={app.muted}>
						{t("Use Telegram HTML: <b>bold</b>, <i>italic</i>, <a href=\"https://…\">link</a>, <tg-spoiler>hidden text</tg-spoiler>. Press Enter for a new line.")}
					</p>
				</div>

				<div className={styles.part}>
					<h3 className={styles.partTitle}>{t("Media")}</h3>
					{content.media.length ? (
						<ul className={styles.items}>
							{content.media.map((item, index) => {
								const file = fileOf(item.attachmentId);
								return (
									<li key={`${item.attachmentId}-${index}`} className={styles.item}>
										<Thumb file={file} />
										<NativeSelect
											className={styles.itemMain}
											aria-label={t("File {index}", {index: index + 1})}
											value={item.attachmentId}
											onChange={event => media(index, {attachmentId: event.target.value})}
										>
											{file ? null : <NativeSelectOption value={item.attachmentId}>{t("File unavailable")}</NativeSelectOption>}
											{files.map(option => (
												<NativeSelectOption key={option.id} value={option.id}>
													{option.fileName}, {fileSize(option.size)}
												</NativeSelectOption>
											))}
										</NativeSelect>
										<NativeSelect
											aria-label={t("How to send file {index}", {index: index + 1})}
											value={item.kind}
											disabled={published}
											onChange={event => media(index, {kind: event.target.value as MediaKind})}
										>
											{Object.entries(mediaKindNames).map(([kind, name]) => (
												<NativeSelectOption key={kind} value={kind}>
													{name}
												</NativeSelectOption>
											))}
										</NativeSelect>
										{spoilerKinds.includes(item.kind) ? (
											<label className={styles.check}>
												<Checkbox checked={item.spoiler} onCheckedChange={spoiler => media(index, {spoiler})} />
												{t("Hide")}
											</label>
										) : null}
										{published ? null : (
											<span className={app.rowActions}>
												<Button variant="ghost" size="icon-sm" aria-label={t("Move up")} disabled={index === 0} onClick={() => move(index, -1)}>
													<ArrowUpIcon aria-hidden="true" strokeWidth={1.5} />
												</Button>
												<Button
													variant="ghost"
													size="icon-sm"
													aria-label={t("Move down")}
													disabled={index === content.media.length - 1}
													onClick={() => move(index, 1)}
												>
													<ArrowDownIcon aria-hidden="true" strokeWidth={1.5} />
												</Button>
												<Button
													variant="ghost"
													size="icon-sm"
													aria-label={t("Remove file {index} from the post", {index: index + 1})}
													onClick={() => change({media: content.media.filter((_, at) => at !== index)})}
												>
													<XIcon aria-hidden="true" strokeWidth={1.5} />
												</Button>
											</span>
										)}
									</li>
								);
							})}
						</ul>
					) : (
						<p className={app.muted}>{t("No media in the post.")}</p>
					)}
					<div className={styles.actions}>
						{!published && unused.length && content.media.length < MEDIA_LIMIT ? (
							<NativeSelect
								aria-label={t("Add an issue file")}
								value=""
								onChange={event => {
									const file = fileOf(event.target.value);
									if (file) append(file);
								}}
							>
								<NativeSelectOption value="">{t("Add an issue file")}</NativeSelectOption>
								{unused.map(file => (
									<NativeSelectOption key={file.id} value={file.id}>
										{file.fileName}, {fileSize(file.size)}
									</NativeSelectOption>
								))}
							</NativeSelect>
						) : null}
						<input
							ref={upload}
							type="file"
							multiple
							className={app.srOnly}
							tabIndex={-1}
							aria-hidden="true"
							onChange={event => {
								void send([...(event.target.files ?? [])]);
								event.target.value = "";
							}}
						/>
						<Button variant="outline" size="sm" disabled={uploading} aria-busy={uploading || undefined} onClick={() => upload.current?.click()}>
							<UploadIcon aria-hidden="true" strokeWidth={1.5} />
							{uploading ? t("Uploading file") : t("Upload file")}
						</Button>
					</div>
					<p className={app.muted}>
						{t("Up to {MEDIA_LIMIT} issue files. Photos up to 10 MB, other files up to 50 MB. A post can have only one GIF animation, and audio and documents form an album only with files of the same type.", {MEDIA_LIMIT})}
					</p>
				</div>

				<div className={styles.part}>
					<h3 className={styles.partTitle}>{t("Link buttons")}</h3>
					{content.media.length > 1 && buttons.length ? (
						<p className={styles.error}>{t("An album cannot have buttons: keep one file or remove the buttons.")}</p>
					) : null}
					{buttons.map((row, rowIndex) => (
						<div key={rowIndex} className={styles.part}>
							<ul className={styles.items} aria-label={t("Row {rowIndex}", {rowIndex: rowIndex + 1})}>
								{row.map((button, index) => {
									const put = (part: Partial<typeof button>) =>
										setButtons(buttons.map((items, at) => (at === rowIndex ? items.map((item, place) => (place === index ? {...item, ...part} : item)) : items)));
									return (
										<li key={index} className={styles.item}>
											<Input
												className={styles.itemMain}
												aria-label={t("Label of button {index} in row {rowIndex}", {index: index + 1, rowIndex: rowIndex + 1})}
												placeholder={t("Label##button")}
												maxLength={64}
												value={button.text}
												onChange={event => put({text: event.target.value})}
											/>
											<Input
												className={styles.itemMain}
												aria-label={t("Link of button {index} in row {rowIndex}", {index: index + 1, rowIndex: rowIndex + 1})}
												placeholder="https://…"
												type="url"
												value={button.url}
												onChange={event => put({url: event.target.value})}
											/>
											<Button
												variant="ghost"
												size="icon-sm"
												aria-label={t("Remove button {index} from row {rowIndex}", {index: index + 1, rowIndex: rowIndex + 1})}
												onClick={() =>
													setButtons(
														buttons
															.map((items, at) => (at === rowIndex ? items.filter((_, place) => place !== index) : items))
															.filter(items => items.length)
													)
												}
											>
												<XIcon aria-hidden="true" strokeWidth={1.5} />
											</Button>
										</li>
									);
								})}
							</ul>
							{row.length < ROW_BUTTONS ? (
								<div>
									<Button
										variant="ghost"
										size="sm"
										onClick={() => setButtons(buttons.map((items, at) => (at === rowIndex ? [...items, {text: "", url: ""}] : items)))}
									>
										<PlusIcon aria-hidden="true" strokeWidth={1.5} />
										{t("Button in this row")}
									</Button>
								</div>
							) : null}
						</div>
					))}
					{buttons.length < BUTTON_ROWS ? (
						<div>
							<Button variant="outline" size="sm" onClick={() => setButtons([...buttons, [{text: "", url: ""}]])}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{buttons.length ? t("New row of buttons") : t("Add button")}
							</Button>
						</div>
					) : null}
					<p className={app.muted}>{t("Links start with https:// or tg://. Up to {BUTTON_ROWS} rows, up to {ROW_BUTTONS} buttons in a row.", {BUTTON_ROWS, ROW_BUTTONS})}</p>
				</div>

				{published ? null : (
					<div className={styles.part}>
						<h3 className={styles.partTitle}>{t("Poll")}</h3>
						{poll ? (
							<>
								<Field>
									<FieldLabel htmlFor={`${id}-question`}>{t("Question")}</FieldLabel>
									<Input id={`${id}-question`} maxLength={300} value={poll.question} onChange={event => setPoll({question: event.target.value})} />
								</Field>
								<ul className={styles.items} aria-label={t("Options")}>
									{poll.options.map((option, index) => (
										<li key={index} className={styles.item}>
											<Input
												className={styles.itemMain}
												aria-label={t("Option {index}", {index: index + 1})}
												maxLength={100}
												value={option}
												onChange={event => setPoll({options: poll.options.map((item, at) => (at === index ? event.target.value : item))})}
											/>
											<Button
												variant="ghost"
												size="icon-sm"
												aria-label={t("Remove option {index}", {index: index + 1})}
												disabled={poll.options.length <= 2}
												onClick={() =>
													setPoll({
														options: poll.options.filter((_, at) => at !== index),
														correct: poll.correct === null || poll.correct < index ? poll.correct : poll.correct === index ? null : poll.correct - 1,
													})
												}
											>
												<XIcon aria-hidden="true" strokeWidth={1.5} />
											</Button>
										</li>
									))}
								</ul>
								{poll.options.length < POLL_OPTIONS ? (
									<div>
										<Button variant="ghost" size="sm" onClick={() => setPoll({options: [...poll.options, ""]})}>
											<PlusIcon aria-hidden="true" strokeWidth={1.5} />
											{t("Option")}
										</Button>
									</div>
								) : null}
								<Field>
									<FieldLabel htmlFor={`${id}-correct`}>{t("Type")}</FieldLabel>
									<NativeSelect
										id={`${id}-correct`}
										value={poll.correct === null ? "" : String(poll.correct)}
										onChange={event => setPoll(event.target.value ? {correct: Number(event.target.value), multiple: false} : {correct: null})}
									>
										<NativeSelectOption value="">{t("Poll")}</NativeSelectOption>
										{poll.options.map((option, index) => (
											<NativeSelectOption key={index} value={String(index)}>
												{t("Quiz, correct answer: {option}", {option: option || t("option {index}", {index: index + 1})})}
											</NativeSelectOption>
										))}
									</NativeSelect>
								</Field>
								{poll.correct === null ? (
									<label className={styles.check}>
										<Checkbox checked={poll.multiple} onCheckedChange={multiple => setPoll({multiple})} />
										{t("Allow several answers")}
									</label>
								) : (
									<Field>
										<FieldLabel htmlFor={`${id}-explanation`}>{t("Explanation of the correct answer")}</FieldLabel>
										<Input
											id={`${id}-explanation`}
											maxLength={200}
											value={poll.explanation}
											onChange={event => setPoll({explanation: event.target.value})}
										/>
									</Field>
								)}
								<div>
									<Button variant="ghost" size="sm" onClick={() => change({poll: null})}>
										{t("Remove poll")}
									</Button>
								</div>
							</>
						) : (
							<div>
								<Button
									variant="outline"
									size="sm"
									onClick={() => change({poll: {question: "", options: ["", ""], multiple: false, correct: null, explanation: ""}})}
								>
									<PlusIcon aria-hidden="true" strokeWidth={1.5} />
									{t("Add poll")}
								</Button>
							</div>
						)}
						<p className={app.muted}>{t("The poll goes out as a separate message after the post. Polls in channels are always anonymous.")}</p>
					</div>
				)}

				{published ? null : (
					<div className={styles.part}>
						<h3 className={styles.partTitle}>{t("Sending")}</h3>
						<div className={styles.checks}>
							<label className={styles.check}>
								<Checkbox checked={content.silent} onCheckedChange={silent => change({silent})} />
								{t("Send silently")}
							</label>
							<label className={styles.check}>
								<Checkbox checked={content.protect} onCheckedChange={protect => change({protect})} />
								{t("Prevent forwarding and saving")}
							</label>
							<label className={styles.check}>
								<Checkbox checked={content.pin} onCheckedChange={pin => change({pin})} />
								{t("Pin")}
							</label>
							{content.media.length ? (
								<label className={styles.check}>
									<Checkbox checked={content.captionAbove} onCheckedChange={captionAbove => change({captionAbove})} />
									{t("Caption above media")}
								</label>
							) : null}
						</div>
						{content.media.length ? null : (
							<Field>
								<FieldLabel htmlFor={`${id}-preview`}>{t("Preview of the first link")}</FieldLabel>
								<NativeSelect
									id={`${id}-preview`}
									value={content.linkPreview}
									onChange={event => change({linkPreview: event.target.value as PostContent["linkPreview"]})}
								>
									<NativeSelectOption value="auto">{t("Below the text")}</NativeSelectOption>
									<NativeSelectOption value="above">{t("Above the text")}</NativeSelectOption>
									<NativeSelectOption value="off">{t("No preview")}</NativeSelectOption>
								</NativeSelect>
							</Field>
						)}
						<div className={styles.channels} role="group" aria-labelledby={`${id}-channels`}>
							<span id={`${id}-channels`} className={app.rowName}>
								{t("Channels")}
							</span>
							{channels.length ? (
								channels.map(channel => {
									const chosen = channelIds.includes(channel.id);
									return (
										<label key={channel.id} className={styles.check}>
											<Checkbox
												checked={chosen}
												disabled={!chosen && channel.state !== "ok"}
												onCheckedChange={on =>
													setChannelIds(current => (on ? [...current, channel.id] : current.filter(item => item !== channel.id)))
												}
											/>
											{channelName(channel)}
											{channel.state !== "ok" ? <span className={styles.error}>{channel.error || t("the bot cannot post")}</span> : null}
										</label>
									);
								})
							) : (
								<p className={app.muted}>
									{setup ? (
										<>
											{rich("No channels yet. Connect them in the <a>Telegram settings</a>.", {a: text => <Link href={`/w/${ws.slug}/settings?tab=channels`}>{text}</Link>})}
										</>
									) : (
										t("Loading channels…")
									)}
								</p>
							)}
						</div>
						<Field>
							<FieldLabel htmlFor={`${id}-when`}>{t("When to publish")}</FieldLabel>
							<Input id={`${id}-when`} type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} />
						</Field>
						<p className={app.muted}>{t("With no time, the post goes out as soon as it is accepted.")}</p>
						{ws.isHuman ? (
							<label className={styles.check}>
								<Switch checked={autopublish} onCheckedChange={setAutopublish} />
								{t("An agent can publish this post without review")}
							</label>
						) : null}
					</div>
				)}

				{error ? <FieldError>{error}</FieldError> : null}
				<div className={issue.formActions}>
					<Button disabled={busy || uploading || Boolean(textTrouble)} aria-busy={busy || undefined} onClick={() => void save()}>
						{t("Save post")}
					</Button>
					<Button variant="outline" onClick={onClose}>
						{t("Cancel")}
					</Button>
				</div>
			</div>
			<PostPreview
				content={content}
				channel={channels.find(channel => channelIds.includes(channel.id))?.title ?? post.targets[0]?.title}
				publishAt={fromLocalInput(when)}
			/>
		</div>
	);
}

function Thumb({file}: {file: Attachment | undefined}) {
	if (file?.url && file.contentType.startsWith("image/")) {
		// eslint-disable-next-line @next/next/no-img-element -- a signed link of the storage
		return <img className={styles.thumb} src={file.url} alt="" />;
	}
	if (file?.url && file.contentType.startsWith("video/")) {
		return <video className={styles.thumb} src={file.url} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} />;
	}
	return (
		<span className={styles.thumb}>
			<FileIcon aria-hidden="true" size={16} strokeWidth={1.5} />
		</span>
	);
}

function renderNodes(nodes: PostNode[]): ReactNode[] {
	return nodes.map((node, index) => {
		if (typeof node === "string") return <Fragment key={index}>{node}</Fragment>;
		const children = renderNodes(node.children);
		switch (node.tag) {
			case "b":
				return <strong key={index}>{children}</strong>;
			case "i":
				return <em key={index}>{children}</em>;
			case "u":
				return <u key={index}>{children}</u>;
			case "s":
				return <s key={index}>{children}</s>;
			case "spoiler":
				return (
					<span key={index} className={styles.spoiler} tabIndex={0}>
						{children}
					</span>
				);
			case "a":
				return node.href && safeLink(node.href) ? (
					<a key={index} href={node.href} target="_blank" rel="noopener noreferrer">
						{children}
					</a>
				) : (
					<span key={index} className={styles.link}>
						{children}
					</span>
				);
			case "code":
				return <code key={index}>{children}</code>;
			case "pre":
				return <pre key={index}>{children}</pre>;
			case "blockquote":
				return <blockquote key={index}>{children}</blockquote>;
			case "emoji":
				return <Fragment key={index}>{children}</Fragment>;
		}
	});
}

const clock = perLanguage(locale => new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}));

/** How the post will look in the channel: only Telegram's own tags are shown, as React elements. */
export function PostPreview({content, channel, publishAt}: {content: PostContent; channel?: string; publishAt: string | null}) {
	const files = useAttachments() ?? [];
	const text = readPostHtml(content.text);
	const shown = content.media.flatMap(item => {
		const file = files.find(candidate => candidate.id === item.attachmentId);
		return file ? [{...item, file}] : [];
	});
	const pictures = shown.filter(item => item.kind === "photo" || item.kind === "video" || item.kind === "animation");
	const others = shown.filter(item => item.kind === "document" || item.kind === "audio");
	const body = text.nodes.length ? <p className={styles.text}>{renderNodes(text.nodes)}</p> : null;
	const visual = pictures.length ? (
		<div className={styles.media} data-single={pictures.length === 1 || undefined}>
			{pictures.map(({attachmentId, kind, spoiler, file}, index) => (
				<div key={`${attachmentId}-${index}`} className={styles.mediaCell} data-spoiler={spoiler || undefined}>
					{file.url && file.contentType.startsWith("image/") ? (
						// eslint-disable-next-line @next/next/no-img-element -- a signed link of the storage
						<img src={file.url} alt={file.fileName} />
					) : file.url ? (
						<video src={file.url} muted playsInline loop={kind === "animation"} preload="metadata" aria-label={file.fileName} />
					) : (
						<span className={styles.mediaFile}>{file.fileName}</span>
					)}
				</div>
			))}
		</div>
	) : null;
	const attached = others.map(({attachmentId, file}, index) => (
		<span key={`${attachmentId}-${index}`} className={styles.mediaFile}>
			<FileIcon aria-hidden="true" size={16} strokeWidth={1.5} />
			{file.fileName}, {fileSize(file.size)}
		</span>
	));
	const empty = !body && !shown.length && !content.poll;
	return (
		<div className={styles.preview} aria-label={t("How the post will look in the channel")}>
			<p className={styles.previewLabel}>{t("Preview")}</p>
			{empty ? (
				<p className={app.muted}>{t("The post is empty.")}</p>
			) : body || shown.length ? (
				<div {...sheet} className={styles.bubble}>
					<p className={styles.channelName}>{channel || t("Channel")}</p>
					{content.captionAbove ? body : null}
					{visual}
					{attached}
					{content.captionAbove ? null : body}
					<span className={styles.time}>{clock().format(publishAt ? new Date(publishAt) : new Date())}</span>
				</div>
			) : null}
			{content.buttons.length ? (
				<div className={styles.keyboard}>
					{content.buttons.map((row, rowIndex) => (
						<div key={rowIndex} className={styles.keyboardRow}>
							{row.map((button, index) =>
								safeLink(button.url) ? (
									<a key={index} className={styles.keyboardButton} href={button.url} target="_blank" rel="noopener noreferrer">
										{button.text || t("Button")}
									</a>
								) : (
									<span key={index} className={styles.keyboardButton}>
										{button.text || t("Button")}
									</span>
								)
							)}
						</div>
					))}
				</div>
			) : null}
			{content.poll ? (
				<div {...sheet} className={styles.bubble}>
					<div className={styles.poll}>
						<p className={styles.pollQuestion}>{content.poll.question || t("Question")}</p>
						<span className={app.muted}>{content.poll.correct === null ? t("Anonymous poll") : t("Anonymous quiz")}</span>
						<ul className={styles.pollOptions}>
							{content.poll.options.map((option, index) => (
								<li key={index}>
									<span
										className={styles.pollMark}
										data-multiple={content.poll?.multiple || undefined}
										data-correct={content.poll?.correct === index || undefined}
										aria-hidden="true"
									/>
									{option || t("Option {index}", {index: index + 1})}
								</li>
							))}
						</ul>
					</div>
					<span className={styles.time}>{clock().format(publishAt ? new Date(publishAt) : new Date())}</span>
				</div>
			) : null}
		</div>
	);
}

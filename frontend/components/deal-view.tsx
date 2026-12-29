"use client";

import {PlusIcon, Trash2Icon} from "lucide-react";
import {useCallback, useEffect, useState} from "react";
import {Button, OnFoil} from "@jourloy/00/cast/button";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {main, sheet} from "@jourloy/00/cast/figures";
import {SelectBox} from "@jourloy/00/cast/select";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {ApiError, api, errorText, type Activity, type ClientRequest, type Comment, type Contact, type Deal, type DealPatch, type DealStage} from "@/lib/api";
import {dealStageNames, dealStages, dealWaitsFor, isDue, isLed, reminderOn} from "@/lib/deals";
import {ago, formatDateTime, today} from "@/lib/format";
import {rich, t} from "@/lib/language";
import {AttachmentView} from "./attachments";
import {ClientIssues} from "./client-issues";
import {Confirm} from "./confirm";
import {ContactPicker, ConversationList, NewConversation} from "./conversations";
import {announceIssuesChanged, deleteIssue, useIssuesChanged} from "./create-issue";
import {AmountPicker} from "./deal-amount";
import {IssueMark} from "./issue-kind";
import {Discussion, Question, TextEditor, TitleEditor} from "./issue-view";
import {ProjectMark} from "./label";
import {PagedList} from "./paged-list";
import {AssigneePicker, DueDatePicker} from "./pickers";
import {StageBar, StageNotes} from "./stage";
import {usePageProject, useWorkspace} from "./workspace";
import issueStyles from "./issue.module.css";
import contacts from "./contacts.module.css";
import markdown from "./markdown.module.css";
import styles from "./deals.module.css";
import videos from "./videos.module.css";

type Loaded = {deal: Deal; contact: Contact | null; comments: Comment[]; activity: Activity[]};

export function DealView({identifier}: {identifier: string}) {
	const ws = useWorkspace();
	const router = useRouter();
	const [state, setState] = useState<Loaded | "loading" | "missing" | "failed">("loading");
	const [writing, setWriting] = useState(false);
	usePageProject(typeof state === "object" ? state.deal.project.id : undefined);

	const load = useCallback(async () => {
		try {
			const [{deal}, {comments}, {activity}] = await Promise.all([
				api.deal(ws.slug, identifier),
				api.comments(ws.slug, identifier),
				api.activity(ws.slug, identifier),
			]);
			const contact = deal.contact ? (await api.contact(ws.slug, deal.contact.id, deal.project.id)).contact : null;
			setState({deal, contact, comments, activity});
		} catch (cause) {
			setState(current =>
				cause instanceof ApiError && cause.status === 404 ? "missing" : typeof current === "object" ? current : "failed"
			);
		}
	}, [ws.slug, identifier]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load, identifier);

	const loadConversations = useCallback(
		(offset: number) => {
			if (typeof state !== "object") return Promise.resolve({items: [], total: 0});
			return api
				.conversations(ws.slug, {deal: state.deal.id, project: state.deal.project.id, offset})
				.then(({conversations, total}) => ({items: conversations, total}));
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps -- the list is read again when the deal is another one, not at every change of it
		[ws.slug, typeof state === "object" ? state.deal.id : null]
	);

	if (state === "loading") {
		return (
			<div className={issueStyles.skeleton} aria-busy="true" aria-label={t("Loading the deal")}>
				<Skeleton className={issueStyles.skeletonTitle} />
				<Skeleton className={issueStyles.skeletonBody} />
			</div>
		);
	}
	if (state === "missing" || state === "failed") {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyTitle>{state === "missing" ? t("Deal not found") : t("Could not load the deal")}</EmptyTitle>
					<EmptyDescription>
						{state === "missing" ? t("It was deleted, or the number is wrong.") : t("The server did not respond. The deal has not changed.")}
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					{state === "failed" ? <Button onClick={() => void load()}>{t("Try again")}</Button> : null}
					<Button variant="outline" nativeButton={false} render={<Link href={`/w/${ws.slug}/projects`} />}>
						{t("Go to projects")}
					</Button>
				</EmptyContent>
			</Empty>
		);
	}

	const {deal, contact, comments, activity} = state;
	const projectId = deal.project.id;
	const back = `/w/${ws.slug}/deals?project=${projectId}`;
	const question = comments.find(comment => comment.id === deal.questionId);
	const patch = async (change: DealPatch) => {
		try {
			await api.updateDeal(ws.slug, deal.identifier, change);
			announceIssuesChanged();
			await load();
			return true;
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not change the deal.")), type: "error"});
			return false;
		}
	};
	const remove = async () => {
		try {
			await deleteIssue(ws.slug, deal.identifier);
			toast.add({title: t("Deal {identifier} deleted", {identifier: deal.identifier})});
			router.replace(back);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not delete the deal.")), type: "error"});
		}
	};
	const original = deal.request ? <Original request={deal.request} at={deal.createdAt} /> : null;
	const people = ws.members.filter(member => member.kind === "human");

	return (
		<div className={issueStyles.layout}>
			<article className={issueStyles.main} aria-labelledby="issue-title">
				<nav className={issueStyles.crumbs} aria-label={t("Path to the deal")}>
					<Link href={back}>{t("Deals")}</Link>
					<span aria-hidden="true">/</span>
					<IssueMark kind="deal" />
					<span>{deal.identifier}</span>
					<a href="#properties" className={issueStyles.jump}>{t("Properties")}</a>
				</nav>
				{question ? <Question question={question} identifier={deal.identifier} /> : null}
				<TitleEditor label={t("Title of the deal")} title={deal.title} onSave={title => patch({title})} />
				<Stages stage={deal.stage} />
				<Step deal={deal} onPatch={patch} />
				{/* Until somebody has sorted it out, the request is all there is to read. */}
				{deal.description ? null : original}
				<section className={issueStyles.section} aria-labelledby="description-title">
					<h2 id="description-title" className={issueStyles.h2}>
						{t("What the client wants")}
					</h2>
					<TextEditor
						identifier={deal.identifier}
						text={deal.description}
						words={{
							label: t("What the client wants"),
							empty: deal.stage === "new" ? t("The request is not sorted out yet.") : t("Not described yet."),
							add: t("Describe"),
							edit: t("Edit description"),
							save: t("Save description"),
							placeholder: t("What the client wants, what is known, what to ask and what to do next. Markdown is supported."),
						}}
						onSave={description => patch({description})}
					/>
				</section>
				{deal.description ? original : null}
				<section className={issueStyles.section} aria-labelledby="conversations-title">
					<div className={issueStyles.sectionHeader}>
						<h2 id="conversations-title" className={issueStyles.h2}>
							{t("Conversations")}
						</h2>
						{contact ? (
							<Button variant="outline" onClick={() => setWriting(true)}>
								<PlusIcon aria-hidden="true" strokeWidth={1.5} />
								{t("New conversation")}
							</Button>
						) : null}
					</div>
					{contact ? (
						<PagedList load={loadConversations} empty={<p className={issueStyles.muted}>{t("Nothing written yet. Log the first letter or call here.")}</p>}>
							{conversations => <ConversationList conversations={conversations} withContact={false} />}
						</PagedList>
					) : (
						<p className={issueStyles.muted}>{t("Choose the contact of the deal to keep the correspondence here.")}</p>
					)}
				</section>
				<ClientIssues client={{contact: deal.contact, deal}} projectId={projectId} />
				<Discussion issue={deal} comments={comments} activity={activity} onChanged={load} created={t("deal created")} />
			</article>

			<aside id="properties" className={issueStyles.side} aria-label={t("Properties of the deal")}>
				<dl className={videos.props}>
					<dt>{t("Stage")}</dt>
					<dd>
						<SelectBox
							aria-label={t("Stage")}
							value={deal.stage}
							onChange={stage => void patch({stage})}
							options={dealStages.map(stage => ({value: stage, label: dealStageNames[stage]}))}
						/>
					</dd>
					<dt>{t("Who leads it")}</dt>
					<dd>
						<AssigneePicker
							members={people}
							value={deal.owner}
							title={t("Who leads it")}
							none={t("Anybody")}
							onChange={ownerId => void patch({ownerId})}
						/>
					</dd>
					<dt>{t("Amount")}</dt>
					<dd>
						<AmountPicker value={deal.amount} onChange={amount => void patch({amount})} />
					</dd>
					<dt>{t("Contact")}</dt>
					<dd className={contacts.value}>
						{contact ? (
							<>
								<Link href={`/w/${ws.slug}/contacts/${contact.id}?project=${projectId}`}>{contact.name}</Link>
								{contact.organization ? <span className={contacts.quiet}> · {contact.organization}</span> : null}
								<div>
									<Button variant="ghost" size="sm" onClick={() => void patch({contactId: null})}>
										{t("Choose another")}
									</Button>
								</div>
							</>
						) : (
							<ContactPicker id="deal-contact" projectId={projectId} value={null} onChange={next => next && void patch({contactId: next.id})} />
						)}
					</dd>
					<dt>{t("Project")}</dt>
					<dd>
						<ProjectMark id={projectId} /> <Link href={`/w/${ws.slug}/projects/${projectId}`}>{deal.project.name}</Link>
					</dd>
				</dl>
				<p className={issueStyles.facts}>
					{rich("Created <time>{ago}</time>, updated <time2>{ago2}</time2>.", {time: text => <time dateTime={deal.createdAt} title={formatDateTime(deal.createdAt)}>{text}</time>, ago: ago(deal.createdAt), time2: text => <time dateTime={deal.updatedAt} title={formatDateTime(deal.updatedAt)}>{text}</time>, ago2: ago(deal.updatedAt)})}
				</p>
				<Confirm
					trigger={
						<Button variant="ghost" size="sm" className={issueStyles.danger}>
							<Trash2Icon aria-hidden="true" strokeWidth={1.5} />
							{t("Delete deal")}
						</Button>
					}
					title={t("Delete {identifier}?", {identifier: deal.identifier})}
					description={t("The request and the discussion will be deleted for good. The contact and the conversations will stay.")}
					action={t("Delete deal")}
					onConfirm={() => void remove()}
				/>
			</aside>
			{contact ? (
				<NewConversation contact={contact} dealId={deal.id} projectId={projectId} open={writing} onClose={() => setWriting(false)} />
			) : null}
		</div>
	);
}

/** A lost deal has left the way, so its way is shown without a place on it. */
function Stages({stage}: {stage: DealStage}) {
	const steps: DealStage[] = ["new", "sorted", "talks", "offer"];
	return (
		<StageBar
			label={t("Stages of the deal")}
			steps={steps.map(item => dealStageNames[item])}
			current={stage === "won" ? steps.length : steps.indexOf(stage)}
		/>
	);
}

/** What to do with the deal now. */
function Step({deal, onPatch}: {deal: Deal; onPatch: (change: DealPatch) => Promise<boolean>}) {
	const ws = useWorkspace();
	const [busy, setBusy] = useState(false);
	const agent = deal.stage === "new" && deal.assignee?.kind === "app" ? deal.assignee : null;
	const waits = dealWaitsFor({...deal, questionId: null}, ws.viewer.id);
	const go = (label: string, change: DealPatch, primary = false) => (
		<Button
			key={label}
			variant={primary ? "default" : "outline"}
			disabled={busy}
			onClick={async () => {
				setBusy(true);
				await onPatch(change);
				setBusy(false);
			}}
		>
			{label}
		</Button>
	);
	const lost = go(t("Lost the deal"), {stage: "lost"});
	const take = {stage: "talks", ownerId: ws.viewer.id} as const;
	const again = go(t("Back to talks"), {stage: "talks"});
	const content: Record<DealStage, {title: string; text: string; buttons: React.ReactNode[]}> = {
		new: agent
			? {
					title: t("{agent} is sorting the request out", {agent: agent.name}),
					text: t("It writes down what the client wants, what is known and what to ask. The request itself stays as it came. You need not wait for it."),
					buttons: [go(t("Take it now"), take)],
				}
			: {
					title: t("A new request"),
					text: t("Read it and answer the client."),
					buttons: [go(t("Take the deal"), take, true), go(t("Not a deal"), {stage: "lost"})],
				},
		sorted: {
			title: t("Answer the client"),
			text: t("The request is sorted out. Check it against the client’s own words and take the deal."),
			buttons: [go(t("Take the deal"), take, true), go(t("Not a deal"), {stage: "lost"})],
		},
		talks: {
			title: t("Find out what the client needs"),
			text: t("Keep letters and calls here. An agent can log them too: ask it in a comment."),
			buttons: [go(t("Offer sent"), {stage: "offer"}, true), lost],
		},
		offer: {
			title: t("The client has the offer"),
			text: t("Write down what they decide."),
			buttons: [go(t("Won the deal"), {stage: "won"}, true), lost, again],
		},
		won: {title: t("The deal is won"), text: t("The work itself goes on in ordinary issues of the project."), buttons: [again]},
		lost: {title: t("The deal is lost"), text: t("If the client comes back, bring it back to talks."), buttons: [again]},
	};
	const {title, text, buttons} = {
		...content[deal.stage],
		...(isDue(deal)
			? {title: t("Time to write to the client"), text: t("Log the letter or call below, and the reminder will go away by itself. If it is too early, choose another day.")}
			: null),
	};
	return (
		<section {...(waits ? main : sheet)} className={videos.step} aria-labelledby="step-title">
			<h2 id="step-title" className={videos.stepTitle}>{title}</h2>
			<p className={videos.stepText}>{text}</p>
			{deal.stage === "new" ? (
				<StageNotes
					instructions=""
					files={[]}
					assignee={agent}
					setupSection={agent ? undefined : "team"}
					projectId={deal.project.id}
					asks={Boolean(deal.questionId)}
				/>
			) : null}
			<OnFoil value={waits}>
				{isLed(deal.stage) ? (
					<div className={styles.remind}>
						<span>{t("Next contact")}</span>
						<DueDatePicker
							value={deal.remindAt && today(new Date(deal.remindAt))}
							title={t("Next contact")}
							none={t("Do not remind")}
							remove={t("Remove the reminder")}
							soon
							onChange={day => void onPatch({remindAt: day && reminderOn(day)})}
						/>
					</div>
				) : null}
				<div className={styles.actions}>{buttons}</div>
			</OnFoil>
		</section>
	);
}

/** What the visitor has sent. Nobody can change it here. */
function Original({request, at}: {request: ClientRequest; at: string}) {
	const known = [
		[t("Name"), request.name],
		[t("Email"), request.email],
		[t("Phone"), request.phone],
		[t("Company"), request.company],
	].filter(([, value]) => value);
	const fields = [...known.map(([name, value]) => ({name, value})), ...request.fields];
	return (
		<section className={issueStyles.section} aria-labelledby="request-title">
			<h2 id="request-title" className={issueStyles.h2}>
				{t("The request as it came")}
			</h2>
			<div {...sheet} className={styles.request}>
				{request.text ? <p className={styles.requestText}>{request.text}</p> : null}
				{fields.length ? (
					<dl className={styles.fields}>
						{fields.map(({name, value}, index) => (
							<div key={index} style={{display: "contents"}}>
								<dt>{name}</dt>
								<dd>{value}</dd>
							</div>
						))}
					</dl>
				) : null}
				{request.files.length ? (
					<ul className={styles.files} aria-label={t("Files of the client")}>
						{request.files.map(({id, name}, index) => (
							<li key={index} className={markdown.markdown}>
								{id ? <AttachmentView id={id} caption={name} /> : t("“{name}” was not saved. Ask the client to send it again.", {name})}
							</li>
						))}
					</ul>
				) : null}
				<p className={contacts.quiet}>{t("From the form on the site, {dateTime}. Nobody can change it.", {dateTime: formatDateTime(at)})}</p>
			</div>
		</section>
	);
}

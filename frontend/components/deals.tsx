"use client";

import {BellIcon, ClipboardListIcon, PlusIcon} from "lucide-react";
import {useCallback, useEffect, useId, useState, type DragEvent, type FormEvent} from "react";
import {Button} from "@jourloy/00/cast/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/cast/dialog";
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from "@jourloy/00/cast/empty";
import {main, sheet} from "@jourloy/00/cast/figures";
import {Field, FieldDescription, FieldError, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Skeleton} from "@jourloy/00/ui/skeleton";
import {Textarea} from "@jourloy/00/ui/textarea";
import {toast} from "@jourloy/00/ui/toast";
import {Link, useRouter} from "@/components/navigation";
import {api, errorText, type Contact, type Deal, type DealStage} from "@/lib/api";
import {dealColumns, dealStageNames, dealTotals, dealWaitsFor, formatAmount, isClosed, isDue, parseAmount} from "@/lib/deals";
import {ago, formatDateTime, formatDay, today} from "@/lib/format";
import {t} from "@/lib/language";
import {ContactPicker} from "./conversations";
import {announceIssuesChanged, useIssuesChanged} from "./create-issue";
import {AmountFields, amountHint, lastCurrency, rememberCurrency} from "./deal-amount";
import {UserAvatar, WaitingIcon} from "./icons";
import {PageHeader} from "./page-header";
import {RequestFormDialog} from "./request-form";
import {useWorkspace} from "./workspace";
import app from "./app.module.css";
import contacts from "./contacts.module.css";
import issues from "./issues.module.css";
import styles from "./deals.module.css";

/** Its own type: a dragged link carries its address as plain text. */
const DRAG_TYPE = "application/x-domovoi-deal";
/** A closed column shows its latest deals until the rest is asked for. */
const CLOSED_SHOWN = 10;

const contactName = (deal: Deal) => [deal.contact?.name, deal.contact?.organization].filter(Boolean).join(" · ");

export function DealsPage({projectId}: {projectId: string}) {
	const ws = useWorkspace();
	const project = ws.projects.find(item => item.id === projectId);
	const [deals, setDeals] = useState<Deal[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [creating, setCreating] = useState(false);
	const [form, setForm] = useState(false);
	const closeForm = useCallback(() => setForm(false), []);

	const load = useCallback(async () => {
		try {
			setDeals((await api.deals(ws.slug, {project: projectId})).deals);
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, [ws.slug, projectId]);
	useEffect(() => {
		void load();
	}, [load]);
	useIssuesChanged(load);

	const move = async (deal: Deal, stage: DealStage) => {
		if (deal.stage === stage) return;
		const put = (next: Deal) => setDeals(current => current && current.map(item => (item.id === next.id ? next : item)));
		put({...deal, stage, stageAt: new Date().toISOString()});
		try {
			put((await api.updateDeal(ws.slug, deal.identifier, {stage})).deal);
			announceIssuesChanged();
		} catch (cause) {
			put(deal);
			toast.add({title: errorText(cause, t("Could not move the deal.")), type: "error"});
		}
	};

	return (
		<>
			<PageHeader
				title={t("Deals")}
				description={t("Requests of clients from the first message to the result. An agent sorts a new request out, and from there you lead the deal, yourself or through an agent.")}
				actions={
					<>
						<Button variant="outline" onClick={() => setForm(true)}>
							<ClipboardListIcon aria-hidden="true" strokeWidth={1.5} />
							{t("Request form")}
						</Button>
						<Button onClick={() => setCreating(true)}>
							<PlusIcon aria-hidden="true" strokeWidth={1.5} />
							{t("New deal")}
						</Button>
					</>
				}
			/>
			{deals === null ? (
				failed ? (
					<Empty>
						<EmptyHeader>
							<EmptyTitle>{t("Could not load the deals")}</EmptyTitle>
							<EmptyDescription>{t("The service did not respond. The deals have not changed.")}</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button onClick={() => void load()}>{t("Try again")}</Button>
						</EmptyContent>
					</Empty>
				) : (
					<div className={issues.skeleton} aria-busy="true" aria-label={t("Loading deals")}>
						{[0, 1, 2, 3].map(row => (
							<Skeleton key={row} className={issues.skeletonRow} />
						))}
					</div>
				)
			) : deals.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>{t("No deals yet")}</EmptyTitle>
						<EmptyDescription>
							{t("Connect the form of your site, and every request will come here by itself. A request that came by mail or phone you can write down yourself.")}
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button onClick={() => setForm(true)}>{t("Connect a form")}</Button>
						<Button variant="outline" onClick={() => setCreating(true)}>{t("Write down a deal")}</Button>
					</EmptyContent>
				</Empty>
			) : (
				<Board deals={deals} onMove={move} />
			)}
			{form && project ? <RequestFormDialog project={project} onClose={closeForm} /> : null}
			<Dialog open={creating} onOpenChange={setCreating}>
				<DialogContent closeLabel={t("Close")} className={app.createDialog}>
					{creating ? <NewDealForm projectId={projectId} onClose={() => setCreating(false)} /> : null}
				</DialogContent>
			</Dialog>
		</>
	);
}

/** A column for each stage. A deal is dragged between them; its page changes the stage as well. */
function Board({deals, onMove}: {deals: Deal[]; onMove: (deal: Deal, stage: DealStage) => Promise<void>}) {
	const [over, setOver] = useState<DealStage | null>(null);
	const [all, setAll] = useState<DealStage[]>([]);
	const drop = (event: DragEvent, stage: DealStage) => {
		event.preventDefault();
		setOver(null);
		const deal = deals.find(item => item.id === event.dataTransfer.getData(DRAG_TYPE));
		if (deal) void onMove(deal, stage);
	};
	const counted = deals.some(deal => deal.amount);
	return (
		<div className={styles.board} role="group" aria-label={t("Deals by stage")}>
			{dealColumns(deals).map(({stage, deals: column}) => {
				const shown = isClosed(stage) && !all.includes(stage) ? column.slice(0, CLOSED_SHOWN) : column;
				return (
					<section
						key={stage}
						className={`${styles.column} ${over === stage ? styles.over : ""}`}
						aria-labelledby={`deals-${stage}`}
						onDragOver={event => {
							if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
							event.preventDefault();
							setOver(stage);
						}}
						onDragLeave={event => {
							if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
						}}
						onDrop={event => drop(event, stage)}
					>
						<div className={styles.columnHead}>
							<h2 id={`deals-${stage}`} className={issues.groupName}>{dealStageNames[stage]}</h2>
							<span className={issues.groupCount}>{column.length}</span>
						</div>
						{counted ? (
							<ul className={styles.totals} aria-label={t("Total: {stage}", {stage: dealStageNames[stage]})}>
								{dealTotals(column).map(total => (
									<li key={total.currency}>{formatAmount(total)}</li>
								))}
							</ul>
						) : null}
						<ul className={styles.cards}>
							{shown.map(deal => (
								<DealCard key={deal.id} deal={deal} />
							))}
						</ul>
						{shown.length < column.length ? (
							<Button variant="ghost" size="sm" onClick={() => setAll(current => [...current, stage])}>
								{t("Show all {n}", {n: column.length})}
							</Button>
						) : null}
					</section>
				);
			})}
		</div>
	);
}

function DealCard({deal}: {deal: Deal}) {
	const ws = useWorkspace();
	const waits = dealWaitsFor(deal, ws.viewer.id);
	const who = contactName(deal);
	return (
		<li
			{...(waits ? main : sheet)}
			className={styles.card}
			draggable
			onDragStart={event => {
				event.dataTransfer.setData(DRAG_TYPE, deal.id);
				event.dataTransfer.effectAllowed = "move";
			}}
		>
			<Link href={`/w/${ws.slug}/deal/${deal.identifier}`} className={styles.cardTitle} draggable={false}>
				{deal.title}
			</Link>
			{who ? <span className={styles.cardWho}>{who}</span> : null}
			{deal.amount ? <span className={styles.cardAmount}>{formatAmount(deal.amount)}</span> : null}
			{deal.remindAt ? (
				<span className={styles.cardRemind}>
					<BellIcon aria-hidden="true" size={14} strokeWidth={1.5} />
					{isDue(deal) ? t("Time to write") : formatDay(today(new Date(deal.remindAt)))}
				</span>
			) : null}
			<span className={styles.cardFoot}>
				{waits ? <WaitingIcon /> : null}
				<span>{deal.identifier}</span>
				<time dateTime={deal.stageAt} title={formatDateTime(deal.stageAt)}>{ago(deal.stageAt)}</time>
				<UserAvatar user={deal.assignee} size="sm" />
			</span>
		</li>
	);
}

/** The deals of a contact, a line each. */
export function DealRows({deals}: {deals: Deal[]}) {
	const ws = useWorkspace();
	return (
		<ul {...sheet} className={contacts.rows}>
			{deals.map(deal => (
				<li key={deal.id} className={`${contacts.row} ${styles.row}`}>
					<Link href={`/w/${ws.slug}/deal/${deal.identifier}`} className={contacts.name}>{deal.title}</Link>
					<span className={styles.cardAmount}>{deal.amount ? formatAmount(deal.amount) : null}</span>
					<span className={contacts.quiet}>{dealStageNames[deal.stage]}</span>
					<time className={contacts.quiet} dateTime={deal.stageAt} title={formatDateTime(deal.stageAt)}>{ago(deal.stageAt)}</time>
				</li>
			))}
		</ul>
	);
}

function NewDealForm({projectId, onClose}: {projectId: string; onClose: () => void}) {
	const ws = useWorkspace();
	const router = useRouter();
	const id = useId();
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [contact, setContact] = useState<Contact | null>(null);
	const [sum, setSum] = useState("");
	const [currency, setCurrency] = useState(lastCurrency);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!title.trim()) {
			setError(t("Say what the client wants."));
			return;
		}
		const value = sum.trim() ? parseAmount(sum) : null;
		if (sum.trim() && value === null) {
			setError(amountHint());
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const amount = value === null ? null : {value, currency};
			const {deal} = await api.createDeal(ws.slug, {projectId, title, description, contactId: contact?.id, amount});
			if (amount) rememberCurrency(currency);
			announceIssuesChanged();
			onClose();
			router.push(`/w/${ws.slug}/deal/${deal.identifier}`);
		} catch (cause) {
			setError(errorText(cause, t("Could not create the deal. Try again.")));
			setBusy(false);
		}
	};

	return (
		<form onSubmit={submit} className={app.createForm} noValidate>
			<DialogHeader>
				<DialogTitle>{t("New deal")}</DialogTitle>
				<DialogDescription>{t("A request that came some other way than by the form. You will lead it.")}</DialogDescription>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor={`${id}-title`}>{t("What the client wants")}</FieldLabel>
				<Input
					id={`${id}-title`}
					value={title}
					maxLength={255}
					autoFocus
					aria-invalid={error && !title.trim() ? true : undefined}
					onChange={event => setTitle(event.target.value)}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-contact`}>{t("Contact")}</FieldLabel>
				<ContactPicker id={`${id}-contact`} projectId={projectId} value={contact} onChange={setContact} />
				<FieldDescription>{t("You can choose it later on the page of the deal.")}</FieldDescription>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-amount`}>{t("Amount")}</FieldLabel>
				<AmountFields
					id={`${id}-amount`}
					text={sum}
					currency={currency}
					invalid={Boolean(error && sum.trim() && parseAmount(sum) === null)}
					onText={setSum}
					onCurrency={setCurrency}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-description`}>{t("Description")}</FieldLabel>
				<Textarea
					id={`${id}-description`}
					rows={6}
					value={description}
					placeholder={t("What is known: the task, dates, budget. Markdown is supported.")}
					onChange={event => setDescription(event.target.value)}
				/>
			</Field>
			{error ? <FieldError>{error}</FieldError> : null}
			<DialogFooter>
				<Button type="button" variant="outline" onClick={onClose}>
					{t("Cancel")}
				</Button>
				<Button type="submit" disabled={busy} aria-busy={busy || undefined}>
					{t("Create deal")}
				</Button>
			</DialogFooter>
		</form>
	);
}

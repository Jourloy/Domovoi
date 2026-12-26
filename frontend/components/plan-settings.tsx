"use client";

import {useSearchParams} from "next/navigation";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {atmosphereDropProps} from "@jourloy/00/components";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Progress, ProgressLabel, ProgressValue} from "@jourloy/00/ui/progress";
import {Spinner} from "@jourloy/00/ui/spinner";
import {toast} from "@jourloy/00/ui/toast";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import {useRouter} from "@/components/navigation";
import {api, errorText} from "@/lib/api";
import {billingPeriods, gigabytes, largerPlans, planPrice, type Billing, type BillingInterval, type Plan} from "@/lib/billing";
import {formatDate} from "@/lib/format";
import {locale, t} from "@/lib/language";
import {SERVER_GUIDE} from "@/lib/releases";
import styles from "./app.module.css";
import own from "./plan-settings.module.css";
import {Confirm} from "./confirm";
import {Panel, Shelf} from "./settings-panel";
import cards from "./settings.module.css";
import {useWorkspace} from "./workspace";

const CHECK_MS = 3000;
/** The payment is known within a minute or two even if the first word of it is lost. */
const CHECK_FOR_MS = 150_000;

type Offer = {plan: Plan; intervalMonths: BillingInterval};

function Checkout({plan, intervalMonths, current, onClose}: Offer & {
	current: Billing["subscription"];
	onClose: () => void;
}) {
	const ws = useWorkspace();
	const id = useId();
	const period = billingPeriods[intervalMonths];
	const price = plan[period.price];
	const [email, setEmail] = useState(current?.email ?? "");
	const [accepted, setAccepted] = useState(false);
	const [busy, setBusy] = useState(false);

	const pay = async (event: FormEvent) => {
		event.preventDefault();
		setBusy(true);
		try {
			const {url} = await api.checkout({
				plan: plan.id, intervalMonths, price, currency: "USD", email, renewalAccepted: accepted, workspace: ws.slug,
			});
			window.location.assign(url);
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not create the payment. You were not charged, try again.")), type: "error"});
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={open => (open ? null : onClose())}>
			<DialogContent closeLabel={t("Close")}>
				<DialogHeader>
					<DialogTitle>
						{t("{name} plan, {planPrice} for {label}", {name: plan.name, planPrice: planPrice(price), label: period.label})}
					</DialogTitle>
					<DialogDescription>
						{current ? t("You pay on a separate payment page. The new plan starts right after the payment, and the previous one is no longer charged. What is left of it is not refunded or counted toward the price.") : t("You pay on a separate payment page. The plan starts right after the payment.")}
					</DialogDescription>
				</DialogHeader>
				<form id={id} className={styles.stack} onSubmit={event => void pay(event)}>
					<Field>
						<FieldLabel htmlFor={`${id}-email`}>{t("Email for the receipt")}</FieldLabel>
						<Input
							id={`${id}-email`}
							type="email"
							autoComplete="email"
							required
							value={email}
							onChange={event => setEmail(event.target.value)}
						/>
					</Field>
					<label className={own.consent}>
						<Checkbox required checked={accepted} onCheckedChange={setAccepted} />
						{t("I agree to be charged {planPrice} every {days} days until I turn off renewal", {planPrice: planPrice(price), days: period.days})}
					</label>
				</form>
				<DialogFooter>
					<Button variant="outline" onClick={onClose}>
						{t("Cancel")}
					</Button>
					<Button type="submit" form={id} disabled={busy || !accepted} aria-busy={busy || undefined}>
						{t("Continue to payment")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** The person's own plan: it covers all the workspaces they pay for, not only the open one. */
export function PlanSettings() {
	const ws = useWorkspace();
	const router = useRouter();
	const payment = useSearchParams().get("payment");
	const [billing, setBilling] = useState<Billing | null>(null);
	const [failed, setFailed] = useState(false);
	const [buying, setBuying] = useState<Offer | null>(null);
	const [selected, setSelected] = useState<BillingInterval | null>(null);
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		try {
			setBilling(await api.billing());
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, []);
	useEffect(() => {
		void load();
	}, [load]);

	// Back from the payment page. The address says nothing about the money: the plan changes when the API hears of it.
	const waiting = billing !== null && (payment === "pro" || payment === "studio") && largerPlans(billing).some(({id}) => id === payment);
	const [late, setLate] = useState(false);
	useEffect(() => {
		if (!waiting) return;
		const timer = setInterval(() => void load(), CHECK_MS);
		const end = setTimeout(() => {
			clearInterval(timer);
			setLate(true);
		}, CHECK_FOR_MS);
		return () => {
			clearInterval(timer);
			clearTimeout(end);
		};
	}, [waiting, load]);

	const stop = async () => {
		setBusy(true);
		try {
			await api.stopRenewal();
			await load();
			toast.add({title: t("Renewal turned off")});
		} catch (cause) {
			toast.add({title: errorText(cause, t("Could not turn off renewal. Try again.")), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	if (!billing) {
		return failed ? (
			<Panel note={t("Could not load the plan.")}>
				<div>
					<Button variant="outline" onClick={() => void load()}>
						{t("Try again")}
					</Button>
				</div>
			</Panel>
		) : (
			<Panel>
				<p className={styles.muted} role="status">
					<Spinner aria-hidden="true" />{" "}{t("Loading the plan")}
				</p>
			</Panel>
		);
	}

	const {plans, usage, subscription} = billing;
	const activeMonths = subscription?.intervalMonths ?? 1;
	const intervalMonths = selected ?? activeMonths;
	const period = billingPeriods[intervalMonths];
	const plan = plans.find(({id}) => id === billing.plan)!;
	const larger = largerPlans(billing);
	return (
		<>
			<Panel title={t("{name} plan", {name: plan.name})}>
				{waiting ? (
					<p className={styles.muted} role="status">
						{late ? (
							t("The payment is not confirmed yet. If you were charged, the plan will turn on by itself when the payment is confirmed.")
						) : (
							<>
								<Spinner aria-hidden="true" />{" "}{t("Waiting for the payment to be confirmed")}
							</>
						)}
					</p>
				) : null}
				{payment === "failed" ? <p className={styles.muted}>{t("The payment failed, and your plan has not changed.")}</p> : null}
				{subscription ? (
					<p className={styles.muted}>
						{subscription.renews
							? t("On {date} you will be charged {planPrice} for the next {days} days. Receipts go to {email}.", {date: formatDate(subscription.paidUntil), planPrice: planPrice(subscription.price, subscription.currency), days: billingPeriods[activeMonths].days, email: subscription.email})
							: t("Active until {date}, with no further charges. After that the free plan starts: your issues and files will stay, but you will not be able to add new ones over its limits.", {date: formatDate(subscription.paidUntil)})}
					</p>
				) : null}
				<div className={own.usage}>
					<Progress locale={locale()} value={Math.min(100, (usage.storage / plan.storage) * 100)}>
						<ProgressLabel>{t("Files")}</ProgressLabel>
						<ProgressValue>{() => t("{gigabytes} of {gigabytes2}", {gigabytes: gigabytes(usage.storage), gigabytes2: gigabytes(plan.storage)})}</ProgressValue>
					</Progress>
					{plan.issues === null ? null : (
						<Progress locale={locale()} value={Math.min(100, (usage.issues / plan.issues) * 100)}>
							<ProgressLabel>{t("Issues")}</ProgressLabel>
							<ProgressValue>{() => t("{issues} of {issues2}", {issues: usage.issues, issues2: plan.issues})}</ProgressValue>
						</Progress>
					)}
					<p className={styles.muted}>
						{ws.isOwner ? t("One plan covers all workspaces you created. Archived files take up space, archived issues do not count.") : t("One plan covers all workspaces you created. Archived files take up space, archived issues do not count. The workspace open now is paid for by its owner.")}
					</p>
				</div>
				{subscription?.renews ? (
					<div>
						<Confirm
							trigger={
								<Button variant="outline" disabled={busy} aria-busy={busy || undefined}>
									{t("Turn off renewal")}
								</Button>
							}
							title={t("Turn off renewal?")}
							description={t("The {name} plan stays until {date}, then the free one starts. You can choose this plan again after that date.", {name: plan.name, date: formatDate(subscription.paidUntil)})}
							action={t("Turn off")}
							onConfirm={() => void stop()}
						/>
					</div>
				) : null}
			</Panel>
			<Shelf
				title={t("Plans")}
				action={
					plans.some(item => item.yearPrice) ? (
						<ToggleGroup
							aria-label={t("Billing period")}
							variant="outline"
							value={[String(intervalMonths)]}
							onValueChange={([value]) => value && setSelected(Number(value) as BillingInterval)}
						>
							{Object.entries(billingPeriods).map(([months, item]) => (
								<ToggleGroupItem key={months} value={months}>
									{item.label}
								</ToggleGroupItem>
							))}
						</ToggleGroup>
					) : null
				}
			>
				<ul className={cards.cards}>
					{plans.map(item => (
						<li key={item.id} {...atmosphereDropProps(item.id === plan.id ? "yellow" : undefined)} className={`${cards.card} ${own.plan}`}>
							<h3 className={styles.h3}>{item.name}</h3>
							<p className={own.price}>
								{item.price ? (
									<>
										{planPrice(item[period.price])} <span>{t("for {label}", {label: period.label})}</span>
									</>
								) : (
									planPrice(0)
								)}
							</p>
							<ul>
								<li>{t("{gigabytes} for files", {gigabytes: gigabytes(item.storage)})}</li>
								<li>{item.issues === null ? t("Unlimited issues") : t("Up to {issues} issues", {issues: item.issues})}</li>
							</ul>
							<div className={own.action}>
								{item.id === plan.id ? (
									<span className={styles.muted}>{t("Your plan")}</span>
								) : billing.available && larger.includes(item) ? (
									<Button onClick={() => setBuying({plan: item, intervalMonths})}>{t("Upgrade")}</Button>
								) : null}
							</div>
						</li>
					))}
					<li {...atmosphereDropProps()} className={`${cards.card} ${own.plan}`}>
						<h3 className={styles.h3}>{t("Your own server")}</h3>
						<p className={own.price}>{planPrice(0)}</p>
						<ul>
							<li>{t("As much space for files as your disk has")}</li>
							<li>{t("Unlimited issues")}</li>
						</ul>
						<div className={own.action}>
							<Button variant="outline" nativeButton={false} render={<a href={SERVER_GUIDE} target="_blank" rel="noopener" />}>
								{t("How to install")}
							</Button>
						</div>
					</li>
				</ul>
				{billing.available || !larger.length ? null : <p className={styles.muted}>{t("Payment is not available yet.")}</p>}
			</Shelf>
			{buying ? (
				<Checkout
					{...buying}
					current={subscription}
					onClose={() => {
						setBuying(null);
						if (payment) router.replace(`/w/${ws.slug}/settings?tab=plan`);
					}}
				/>
			) : null}
		</>
	);
}

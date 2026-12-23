"use client";

import {useRouter, useSearchParams} from "next/navigation";
import {useCallback, useEffect, useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/ui/button";
import {Checkbox} from "@jourloy/00/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@jourloy/00/ui/dialog";
import {Field, FieldLabel} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Progress, ProgressLabel, ProgressValue} from "@jourloy/00/ui/progress";
import {Spinner} from "@jourloy/00/ui/spinner";
import {toast} from "@jourloy/00/ui/toast";
import {ToggleGroup, ToggleGroupItem} from "@jourloy/00/ui/toggle-group";
import {api, errorText} from "@/lib/api";
import {billingPeriods, gigabytes, largerPlans, planPrice, type Billing, type BillingInterval, type Plan} from "@/lib/billing";
import {formatDate} from "@/lib/format";
import {SERVER_GUIDE} from "@/lib/releases";
import styles from "./app.module.css";
import own from "./plan-settings.module.css";
import {Confirm} from "./confirm";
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
			toast.add({title: errorText(cause, "Could not create the payment. You were not charged, try again."), type: "error"});
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={open => (open ? null : onClose())}>
			<DialogContent closeLabel="Close">
				<DialogHeader>
					<DialogTitle>
						{plan.name} plan, {planPrice(price)} for {period.label}
					</DialogTitle>
					<DialogDescription>
						You pay on a separate payment page.{" "}
						{current
							? "The new plan starts right after the payment, and the previous one is no longer charged. What is left of it is not refunded or counted toward the price."
							: "The plan starts right after the payment."}
					</DialogDescription>
				</DialogHeader>
				<form id={id} className={styles.stack} onSubmit={event => void pay(event)}>
					<Field>
						<FieldLabel htmlFor={`${id}-email`}>Email for the receipt</FieldLabel>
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
						I agree to be charged {planPrice(price)} every {period.days} days until I turn off renewal
					</label>
				</form>
				<DialogFooter>
					<Button variant="outline" onClick={onClose}>
						Cancel
					</Button>
					<Button type="submit" form={id} disabled={busy || !accepted} aria-busy={busy || undefined}>
						Continue to payment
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
			toast.add({title: "Renewal turned off"});
		} catch (cause) {
			toast.add({title: errorText(cause, "Could not turn off renewal. Try again."), type: "error"});
		} finally {
			setBusy(false);
		}
	};

	if (!billing) {
		return failed ? (
			<div className={styles.stack}>
				<p className={styles.muted}>Could not load the plan.</p>
				<div>
					<Button variant="outline" onClick={() => void load()}>
						Try again
					</Button>
				</div>
			</div>
		) : (
			<p className={styles.muted} role="status">
				<Spinner aria-hidden="true" /> Loading the plan
			</p>
		);
	}

	const {plans, usage, subscription} = billing;
	const activeMonths = subscription?.intervalMonths ?? 1;
	const intervalMonths = selected ?? activeMonths;
	const period = billingPeriods[intervalMonths];
	const plan = plans.find(({id}) => id === billing.plan)!;
	const larger = largerPlans(billing);
	return (
		<section className={`${styles.stack} ${own.section}`} aria-labelledby="plan-title">
			<h2 id="plan-title" className={styles.h2}>
				{plan.name} plan
			</h2>
			{waiting ? (
				<p className={styles.muted} role="status">
					{late ? (
						"The payment is not confirmed yet. If you were charged, the plan will turn on by itself when the payment is confirmed."
					) : (
						<>
							<Spinner aria-hidden="true" /> Waiting for the payment to be confirmed
						</>
					)}
				</p>
			) : null}
			{payment === "failed" ? <p className={styles.muted}>The payment failed, and your plan has not changed.</p> : null}
			{subscription ? (
				<p className={styles.muted}>
					{subscription.renews
						? `On ${formatDate(subscription.paidUntil)} you will be charged ${planPrice(subscription.price, subscription.currency)} for the next ${billingPeriods[activeMonths].days} days. Receipts go to ${subscription.email}.`
						: `Active until ${formatDate(subscription.paidUntil)}, with no further charges. After that the free plan starts: your issues and files will stay, but you will not be able to add new ones over its limits.`}
				</p>
			) : null}
			<div className={own.usage}>
				<Progress locale="en-US" value={Math.min(100, (usage.storage / plan.storage) * 100)}>
					<ProgressLabel>Files</ProgressLabel>
					<ProgressValue>{() => `${gigabytes(usage.storage)} of ${gigabytes(plan.storage)}`}</ProgressValue>
				</Progress>
				{plan.issues === null ? null : (
					<Progress locale="en-US" value={Math.min(100, (usage.issues / plan.issues) * 100)}>
						<ProgressLabel>Issues</ProgressLabel>
						<ProgressValue>{() => `${usage.issues} of ${plan.issues}`}</ProgressValue>
					</Progress>
				)}
				<p className={styles.muted}>
					One plan covers all workspaces you created. Archived files take up space, archived issues do not count.
					{ws.isOwner ? "" : " The workspace open now is paid for by its owner."}
				</p>
			</div>
			{plans.some(item => item.yearPrice) ? (
				<ToggleGroup
					aria-label="Billing period"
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
			) : null}
			<ul className={own.plans}>
				{plans.map(item => (
					<li key={item.id} className={own.plan}>
						<h3 className={styles.h3}>{item.name}</h3>
						<p className={own.price}>
							{item.price ? (
								<>
									{planPrice(item[period.price])} <span>for {period.label}</span>
								</>
							) : (
								planPrice(0)
							)}
						</p>
						<ul>
							<li>{gigabytes(item.storage)} for files</li>
							<li>{item.issues === null ? "Unlimited issues" : `Up to ${item.issues} issues`}</li>
						</ul>
						<div className={own.action}>
							{item.id === plan.id ? (
								<span className={styles.muted}>Your plan</span>
							) : billing.available && larger.includes(item) ? (
								<Button onClick={() => setBuying({plan: item, intervalMonths})}>Upgrade</Button>
							) : null}
						</div>
					</li>
				))}
				<li className={own.plan}>
					<h3 className={styles.h3}>Your own server</h3>
					<p className={own.price}>{planPrice(0)}</p>
					<ul>
						<li>As much space for files as your disk has</li>
						<li>Unlimited issues</li>
					</ul>
					<div className={own.action}>
						<Button variant="outline" nativeButton={false} render={<a href={SERVER_GUIDE} target="_blank" rel="noopener" />}>
							How to install
						</Button>
					</div>
				</li>
			</ul>
			{billing.available || !larger.length ? null : <p className={styles.muted}>Payment is not available yet.</p>}
			{subscription?.renews ? (
				<div>
					<Confirm
						trigger={
							<Button variant="outline" disabled={busy} aria-busy={busy || undefined}>
								Turn off renewal
							</Button>
						}
						title="Turn off renewal?"
						description={`The ${plan.name} plan stays until ${formatDate(subscription.paidUntil)}, then the free one starts. You can choose this plan again after that date.`}
						action="Turn off"
						onConfirm={() => void stop()}
					/>
				</div>
			) : null}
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
		</section>
	);
}

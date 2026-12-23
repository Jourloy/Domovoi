/* Plans and their payment, "Plans and payment" in docs/api.md of the Domovoi repository. */

export type PlanId = "free" | "pro" | "studio";
export const billingPeriods = {
	1: {label: "1 month", days: 30, price: "price"},
	6: {label: "6 months", days: 180, price: "sixMonthPrice"},
	12: {label: "1 year", days: 365, price: "yearPrice"},
} as const;
export type BillingInterval = keyof typeof billingPeriods;

export type Plan = {
	id: PlanId;
	name: string;
	/** Total US dollars for 30, 180 and 365 days. */
	price: number;
	sixMonthPrice: number;
	yearPrice: number;
	/** Bytes. */
	storage: number;
	/** Issues outside the archive, null — any number. */
	issues: number | null;
};
export type Billing = {
	/** From the smallest to the largest. */
	plans: Plan[];
	plan: PlanId;
	usage: {storage: number; issues: number};
	/** Null on the free plan and on one given without payment. */
	subscription: {
		plan: PlanId;
		email: string;
		price: number;
		currency: "USD" | "RUB";
		intervalMonths: BillingInterval;
		paidUntil: string;
		renews: boolean;
	} | null;
	/** The server takes payments. */
	available: boolean;
};
export type Checkout = {
	plan: PlanId;
	intervalMonths: BillingInterval;
	price: number;
	currency: "USD";
	email: string;
	renewalAccepted: boolean;
	workspace: string;
};

const number = new Intl.NumberFormat("en-US", {maximumFractionDigits: 2});

export const planPrice = (price: number, currency: "USD" | "RUB" = "USD") =>
	currency === "RUB" ? `${number.format(price)}\u00a0₽` : `$${number.format(price)}`;
export const gigabytes = (bytes: number) => `${number.format(bytes / 1_000_000_000)}\u00a0GB`;

/** The plans larger than the person's: only these can be bought. */
export function largerPlans({plans, plan}: Billing): Plan[] {
	return plans.slice(plans.findIndex(({id}) => id === plan) + 1);
}

/* Plans and their payment, "Plans and payment" in docs/api.md of the Domovoi repository. */

export type PlanId = "free" | "pro" | "studio";
export type Plan = {
	id: PlanId;
	name: string;
	/** Rubles for 30 days. */
	price: number;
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
	subscription: {plan: PlanId; email: string; paidUntil: string; renews: boolean} | null;
	/** The server takes payments. */
	available: boolean;
};
export type Checkout = {plan: PlanId; email: string; renewalAccepted: boolean; workspace: string};

const number = new Intl.NumberFormat("en-US", {maximumFractionDigits: 2});

export const rubles = (price: number) => `${number.format(price)}\u00a0₽`;
export const gigabytes = (bytes: number) => `${number.format(bytes / 1_000_000_000)}\u00a0GB`;

/** The plans larger than the person's: only these can be bought. */
export function largerPlans({plans, plan}: Billing): Plan[] {
	return plans.slice(plans.findIndex(({id}) => id === plan) + 1);
}

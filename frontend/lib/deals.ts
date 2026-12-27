/* Deals with clients: their stages, and which of them wait for a person. Who sorts a request out decides the API. */
import type {Deal, DealStage} from "./api";
import {t} from "./language";

export const dealStageNames: Record<DealStage, string> = {
	get new() { return t("New##request"); },
	get sorted() { return t("Sorted out##request"); },
	get talks() { return t("In talks"); },
	get offer() { return t("Offer made"); },
	get won() { return t("Won##deal"); },
	get lost() { return t("Lost##deal"); },
};
export const dealStages = Object.keys(dealStageNames) as DealStage[];
export const isClosed = (stage: DealStage) => stage === "won" || stage === "lost";

/** A deal somebody leads: the only one that may have a reminder. */
export const isLed = (stage: DealStage) => stage === "talks" || stage === "offer";
/** The day to write to the client again has come. */
export const isDue = (deal: Pick<Deal, "remindAt">, now = Date.now()) => Boolean(deal.remindAt) && Date.parse(deal.remindAt!) <= now;
/** The API keeps a moment: nine in the morning where the day is chosen. */
export function reminderOn(day: string): string {
	const [y, m, d] = day.split("-").map(Number);
	return new Date(y, m - 1, d, 9).toISOString();
}

/** Somebody has to act, as in `waiting.rs`: an agent asks, the request is to be taken, or it is time to write to the client. */
export function dealWaitsFor(deal: Pick<Deal, "stage" | "assignee" | "questionId" | "remindAt">, viewerId: string): boolean {
	if (deal.questionId) return true;
	return (deal.stage === "new" || deal.stage === "sorted" || isDue(deal)) && (!deal.assignee || deal.assignee.id === viewerId);
}

/** The columns of the board: clients it is time to write to, then what waits longest; the latest first once a deal is closed. */
export function dealColumns(deals: Deal[]): {stage: DealStage; deals: Deal[]}[] {
	return dealStages.map(stage => ({
		stage,
		deals: deals
			.filter(deal => deal.stage === stage)
			.sort((a, b) => Number(isDue(b)) - Number(isDue(a)) || (isClosed(stage) ? -1 : 1) * a.stageAt.localeCompare(b.stageAt)),
	}));
}

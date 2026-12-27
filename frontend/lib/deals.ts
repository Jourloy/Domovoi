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

/** Somebody has to look at it and take it, as in `waiting.rs`: an agent asks, or the request is sorted out or has no agent to do that. */
export function dealWaitsFor(deal: Pick<Deal, "stage" | "assignee" | "questionId">, viewerId: string): boolean {
	if (deal.questionId) return true;
	return (deal.stage === "new" || deal.stage === "sorted") && (!deal.assignee || deal.assignee.id === viewerId);
}

/** The columns of the board: what waits longest comes first while a deal goes on, and the latest first once it is closed. */
export function dealColumns(deals: Deal[]): {stage: DealStage; deals: Deal[]}[] {
	return dealStages.map(stage => ({
		stage,
		deals: deals
			.filter(deal => deal.stage === stage)
			.sort((a, b) => (isClosed(stage) ? -1 : 1) * a.stageAt.localeCompare(b.stageAt)),
	}));
}

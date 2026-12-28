import type {AgentService, ServiceName} from "./api";
import {t} from "./language";

export function available(budget: number, reserved: number) {
	return Math.max(0, Math.floor(budget * 4 / 5) - reserved);
}

/** The services that tell what is left on the account. */
export function tellsBalance(service: ServiceName) {
	return service === "meshy" || service === "elevenlabs";
}

export function limitProblem(item: AgentService) {
	if (item.unlimited) return "";
	if (!item.limit) return t("Set the number of runs and the spending limits.");
	if (item.used >= item.limit) return t("No runs left. Raise the run limit.");
	if (!available(item.budget, item.reserved)) return t("Raise the total budget: it has to cover the reserve and a 20% margin.");
	if (!item.perProject) return t("Set a limit per project.");
	if (!item.perIssue) return t("Set a limit per issue.");
	if (!item.perCall) return t("Set a limit per operation.");
	return "";
}

export function setupStep(saved: AgentService | undefined, agents: string[]) {
	if (!saved) return {step: 1, message: t("Connect the service account.")} as const;
	const problem = limitProblem(saved);
	if (problem) return {step: 2, message: problem} as const;
	if (!saved.agentIds.length || saved.agentIds.some(id => !agents.includes(id))) {
		return {step: 3, message: t("Choose the agents allowed to use the service.")} as const;
	}
	return {step: 4, message: t("Limits and agents are set. Check access to the service.")} as const;
}

export function modelShortfall(item: AgentService) {
	const cost = item.service === "tripo" ? 200 : item.service === "meshy" ? 50 : 0;
	if (!cost || item.unlimited) return "";
	const budget = Math.ceil((item.reserved + cost) * 5 / 4);
	if (item.budget >= budget && Math.min(item.perProject, item.perIssue, item.perCall) >= cost) return "";
	return t("Making a model takes a total budget of at least {budget} credits. Allow at least {cost} credits per project, issue and operation.", {budget, cost});
}

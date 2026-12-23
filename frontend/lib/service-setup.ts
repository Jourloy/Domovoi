import type {AgentService} from "./api";

export function available(budget: number, reserved: number) {
	return Math.max(0, Math.floor(budget * 4 / 5) - reserved);
}

export function limitProblem(item: AgentService) {
	if (!item.limit) return "Set the number of runs and the spending limits.";
	if (item.used >= item.limit) return "No runs left. Raise the run limit.";
	if (!available(item.budget, item.reserved)) return "Raise the total budget: it has to cover the reserve and a 20% margin.";
	if (!item.perProject) return "Set a limit per project.";
	if (!item.perIssue) return "Set a limit per issue.";
	if (!item.perCall) return "Set a limit per operation.";
	return "";
}

export function setupStep(saved: AgentService | undefined, agents: string[]) {
	if (!saved) return {step: 1, message: "Connect the service account."} as const;
	const problem = limitProblem(saved);
	if (problem) return {step: 2, message: problem} as const;
	if (!saved.agentIds.length || saved.agentIds.some(id => !agents.includes(id))) {
		return {step: 3, message: "Choose the agents allowed to use the service."} as const;
	}
	return {step: 4, message: "Limits and agents are set. Check access to the service."} as const;
}

export function modelShortfall(item: AgentService) {
	const cost = item.service === "tripo" ? 200 : item.service === "meshy" ? 50 : 0;
	if (!cost) return "";
	const budget = Math.ceil((item.reserved + cost) * 5 / 4);
	if (item.budget >= budget && Math.min(item.perProject, item.perIssue, item.perCall) >= cost) return "";
	return `Making a model takes a total budget of at least ${budget} credits. Allow at least ${cost} credits per project, issue and operation.`;
}

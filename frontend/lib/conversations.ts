/* Wording of the correspondence with contacts. Which state a conversation is in decides the API. */
import type {Conversation, ConversationResult, ConversationState, MessageStatus} from "./api";

export const stateNames: Record<ConversationState, string> = {
	answered: "Replied",
	waiting: "Awaiting reply",
	failed: "Not delivered",
	draft: "Draft",
	agreed: "Agreed",
	declined: "Declined",
	no_reply: "No reply",
};
export const stateOrder = Object.keys(stateNames) as ConversationState[];
export const results: ConversationResult[] = ["agreed", "declined", "no_reply"];

export const statusNames: Record<MessageStatus, string> = {
	draft: "Draft",
	sent: "Sent",
	delivered: "Delivered",
	read: "Read",
	failed: "Not delivered",
};
export const statusOrder = Object.keys(statusNames) as MessageStatus[];

export function resultOf(state: ConversationState): ConversationResult | null {
	return results.find(result => result === state) ?? null;
}

/** The last message in one line, with who wrote it. */
export function preview({lastMessage}: Pick<Conversation, "lastMessage">): string {
	if (!lastMessage) return "No messages";
	const {direction, status, text} = lastMessage;
	const who = direction === "in" ? "Reply" : status === "draft" ? "Draft" : "We";
	return `${who}: ${text.replace(/\s+/g, " ").trim()}`;
}

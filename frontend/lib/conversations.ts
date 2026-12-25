/* Wording of the correspondence with contacts. Which state a conversation is in decides the API. */
import type {Conversation, ConversationResult, ConversationState, MessageStatus} from "./api";
import {t} from "./language";

export const stateNames: Record<ConversationState, string> = {
	get answered() { return t("Replied"); },
	get waiting() { return t("Awaiting reply"); },
	get failed() { return t("Not delivered"); },
	get draft() { return t("Draft"); },
	get agreed() { return t("Agreed"); },
	get declined() { return t("Declined"); },
	get no_reply() { return t("No reply"); },
};
export const stateOrder = Object.keys(stateNames) as ConversationState[];
export const results: ConversationResult[] = ["agreed", "declined", "no_reply"];

export const statusNames: Record<MessageStatus, string> = {
	get draft() { return t("Draft"); },
	get sent() { return t("Sent"); },
	get delivered() { return t("Delivered"); },
	get read() { return t("Read##by the contact"); },
	get failed() { return t("Not delivered"); },
};
export const statusOrder = Object.keys(statusNames) as MessageStatus[];

export function resultOf(state: ConversationState): ConversationResult | null {
	return results.find(result => result === state) ?? null;
}

/** The last message in one line, with who wrote it. */
export function preview({lastMessage}: Pick<Conversation, "lastMessage">): string {
	if (!lastMessage) return t("No messages");
	const {direction, status, text} = lastMessage;
	const who = direction === "in" ? t("Reply##from the contact") : status === "draft" ? t("Draft") : t("We");
	return `${who}: ${text.replace(/\s+/g, " ").trim()}`;
}

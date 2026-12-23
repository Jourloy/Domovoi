/*
 * No "use client" here on purpose: the parts are markup, `useRender` and the ui Button, so Server Components can render them.
 */
export {
	Attachment,
	AttachmentGroup,
	AttachmentMedia,
	AttachmentContent,
	AttachmentTitle,
	AttachmentDescription,
	AttachmentActions,
	AttachmentAction,
	AttachmentTrigger,
} from "./attachment";
export type {
	AttachmentState,
	AttachmentSize,
	AttachmentOrientation,
	AttachmentMediaVariant,
	AttachmentProps,
	AttachmentMediaProps,
	AttachmentContentProps,
	AttachmentTitleProps,
	AttachmentDescriptionProps,
	AttachmentActionsProps,
	AttachmentActionProps,
	AttachmentTriggerProps,
	AttachmentGroupProps,
} from "./attachment";

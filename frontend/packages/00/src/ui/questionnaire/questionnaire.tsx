"use client";
/*
 * Client module: `QuestionnaireItem` passes whether it is required to its `QuestionnaireError` through a context, and
 * `QuestionnaireProgress` builds the Russian progress text from the render state.
 */
import {cloneElement, createContext, useContext, type ComponentProps, type ReactElement} from "react";
import {mergeProps} from "@base-ui/react/merge-props";
import {Questionnaire as QuestionnairePrimitive} from "@shadcn/react/questionnaire";
import {CheckIcon} from "lucide-react";
import {cn} from "../../utils";
import {buttonVariants, type ButtonProps} from "../button";
import styles from "./questionnaire.module.css";
import {uiText} from "../../locale";

type NavigationStyleProps = Pick<ButtonProps, "size" | "variant">;

export type QuestionnaireProps = ComponentProps<typeof QuestionnairePrimitive.Root>;
export type QuestionnaireProgressProps = ComponentProps<typeof QuestionnairePrimitive.Progress>;
export type QuestionnaireItemProps = ComponentProps<typeof QuestionnairePrimitive.Item>;
export type QuestionnaireTitleProps = ComponentProps<typeof QuestionnairePrimitive.Title>;
export type QuestionnaireDescriptionProps = ComponentProps<typeof QuestionnairePrimitive.Description>;
export type QuestionnaireChoicesProps = ComponentProps<typeof QuestionnairePrimitive.Choices>;
export type QuestionnaireChoiceProps = ComponentProps<typeof QuestionnairePrimitive.Choice>;
export type QuestionnaireChoiceDescriptionProps = ComponentProps<"span">;
export type QuestionnaireInputProps = ComponentProps<typeof QuestionnairePrimitive.Input>;
export type QuestionnaireErrorProps = ComponentProps<typeof QuestionnairePrimitive.Error>;
export type QuestionnaireActionsProps = ComponentProps<"div">;
export type QuestionnairePreviousProps = ComponentProps<typeof QuestionnairePrimitive.Previous> & NavigationStyleProps;
export type QuestionnaireSkipProps = ComponentProps<typeof QuestionnairePrimitive.Skip> & NavigationStyleProps;
export type QuestionnaireNextProps = ComponentProps<typeof QuestionnairePrimitive.Next> & NavigationStyleProps;
export type QuestionnaireSubmitProps = ComponentProps<typeof QuestionnairePrimitive.Submit> & NavigationStyleProps;

/** Whether the surrounding item is required: it picks the default text of `QuestionnaireError`. */
const RequiredContext = createContext(false);

/**
 * A form that walks through its items one at a time. It owns the active item, the answers, validation, progress and
 * navigation; the page, card or dialog around it owns closing, saving and branching. Pass `items` to render the active
 * item, the progress and the shortcuts on the server.
 */
function Questionnaire({className, ...props}: QuestionnaireProps) {
	return <QuestionnairePrimitive.Root data-slot="questionnaire" className={cn(styles.root, className)} {...props} />;
}

/**
 * «Вопрос 2 из 3». `aria-label` and `aria-valuetext` are Russian too, and so are the text and the value a `render` of your
 * own receives (`props.children`, `props["aria-valuetext"]`): spread them, or replace them with your own.
 */
function QuestionnaireProgress({
	className,
	children,
	render,
	"aria-label": ariaLabel = uiText("Ход опроса"),
	"aria-valuetext": valueText,
	...props
}: QuestionnaireProgressProps) {
	return (
		<QuestionnairePrimitive.Progress
			data-slot="questionnaire-progress"
			aria-label={ariaLabel}
			className={cn(styles.progress, className)}
			render={(progressProps, state) => {
				// No-break spaces: «Вопрос 2 из 3» never ends a line on «из» (00.md section 5.5).
				const text = state.total ? uiText("Вопрос {current}\u00a0из\u00a0{total}", {current: state.current, total: state.total}) : undefined;
				const localized: Record<string, unknown> = {...progressProps, "aria-valuetext": valueText ?? text, children: children ?? text};
				if (typeof render === "function") return render(localized, state);
				if (render) {
					// Same as Base UI does for an element: the element's own props win, the ref comes from the rendered props.
					const element = render as ReactElement<Record<string, unknown>>;
					return cloneElement(element, {...mergeProps(localized, element.props), ref: localized.ref});
				}
				return <div {...localized} />;
			}}
			{...props}
		/>
	);
}

/** A fieldset: one question. Only the active item is visible and reachable; the others are hidden and inert. */
function QuestionnaireItem({className, required, ...props}: QuestionnaireItemProps) {
	return (
		<RequiredContext.Provider value={Boolean(required)}>
			<QuestionnairePrimitive.Item
				data-slot="questionnaire-item"
				required={required}
				className={cn(styles.item, className)}
				{...props}
			/>
		</RequiredContext.Provider>
	);
}

/** The question: the `<legend>` of the item. `render={<DialogTitle />}` or `render={<CardTitle />}` swaps the element. */
function QuestionnaireTitle({className, ...props}: QuestionnaireTitleProps) {
	return (
		<QuestionnairePrimitive.Title
			data-slot="questionnaire-title"
			className={cn(styles.title, className)}
			{...props}
		/>
	);
}

function QuestionnaireDescription({className, ...props}: QuestionnaireDescriptionProps) {
	return (
		<QuestionnairePrimitive.Description
			data-slot="questionnaire-description"
			className={cn(styles.description, className)}
			{...props}
		/>
	);
}

/** The list of answers: choices and, optionally, a free-form input. */
function QuestionnaireChoices({className, ...props}: QuestionnaireChoicesProps) {
	return (
		<QuestionnairePrimitive.Choices
			data-slot="questionnaire-choices"
			className={cn(styles.choices, className)}
			{...props}
		/>
	);
}

/**
 * One answer: a radio button (a checkbox in a `multiple` item) drawn as a 44 px tile. The native input covers the tile, so
 * the whole tile is clickable and keeps native keyboard behaviour. The chosen tile gets the soft plate, an ink contour and a
 * filled indicator. With `shortcuts` on the root, a key chip shows at the end.
 */
function QuestionnaireChoice({children, className, ...props}: QuestionnaireChoiceProps) {
	return (
		<QuestionnairePrimitive.Choice
			data-slot="questionnaire-choice"
			className={cn(styles.choice, className)}
			{...props}
		>
			<QuestionnairePrimitive.ChoiceInput
				data-slot="questionnaire-choice-input"
				className={styles.choiceInput}
			/>
			<span aria-hidden="true" data-slot="questionnaire-choice-indicator" className={styles.indicator}>
				<span data-slot="questionnaire-choice-indicator-dot" className={styles.dot} />
				<CheckIcon
					data-slot="questionnaire-choice-indicator-check"
					className={styles.check}
					strokeWidth={1.5}
				/>
			</span>
			<QuestionnairePrimitive.ChoiceLabel data-slot="questionnaire-choice-label" className={styles.choiceLabel}>
				{children}
			</QuestionnairePrimitive.ChoiceLabel>
			<QuestionnairePrimitive.ChoiceShortcut
				data-slot="questionnaire-choice-shortcut"
				className={styles.shortcut}
			/>
		</QuestionnairePrimitive.Choice>
	);
}

/** A second line under the label of a choice. */
function QuestionnaireChoiceDescription({className, ...props}: QuestionnaireChoiceDescriptionProps) {
	return (
		<span
			data-slot="questionnaire-choice-description"
			className={cn(styles.choiceDescription, className)}
			{...props}
		/>
	);
}

/** A free-form answer next to the fixed choices. It needs a name: `aria-label`, a visible label or `aria-labelledby`. */
function QuestionnaireInput({className, ...props}: QuestionnaireInputProps) {
	return (
		<div data-slot="questionnaire-input-wrapper" className={styles.inputWrapper}>
			<QuestionnairePrimitive.Input
				data-slot="questionnaire-input"
				className={cn(styles.input, className)}
				{...props}
			/>
		</div>
	);
}

/**
 * The error of the item, shown (as `role="alert"`) after a failed step or submit. Without `children` it says what to do:
 * «Выберите ответ, чтобы продолжить» for a required item, «Выберите ответ или пропустите вопрос» for an optional one.
 */
function QuestionnaireError({className, children, ...props}: QuestionnaireErrorProps) {
	const required = useContext(RequiredContext);
	return (
		<QuestionnairePrimitive.Error data-slot="questionnaire-error" className={cn(styles.error, className)} {...props}>
			{children ?? (required ? uiText("Выберите ответ, чтобы продолжить") : uiText("Выберите ответ или пропустите вопрос"))}
		</QuestionnairePrimitive.Error>
	);
}

/** The row of navigation buttons. «Назад» sits at the start; the rest at the end. It wraps on a narrow screen. */
function QuestionnaireActions({className, ...props}: QuestionnaireActionsProps) {
	return <div data-slot="questionnaire-actions" className={cn(styles.actions, className)} {...props} />;
}

/** «Назад»: hidden on the first item. */
function QuestionnairePrevious({
	children,
	className,
	size = "default",
	variant = "outline",
	...props
}: QuestionnairePreviousProps) {
	return (
		<QuestionnairePrimitive.Previous
			data-slot="questionnaire-previous"
			data-size={size}
			data-variant={variant}
			className={cn(buttonVariants({size, variant}), styles.navigation, styles.previous, className)}
			{...props}
		>
			{children ?? uiText("Назад")}
		</QuestionnairePrimitive.Previous>
	);
}

/** «Пропустить»: shown only on an optional item. */
function QuestionnaireSkip({
	children,
	className,
	size = "default",
	variant = "outline",
	...props
}: QuestionnaireSkipProps) {
	return (
		<QuestionnairePrimitive.Skip
			data-slot="questionnaire-skip"
			data-size={size}
			data-variant={variant}
			className={cn(buttonVariants({size, variant}), styles.navigation, className)}
			{...props}
		>
			{children ?? uiText("Пропустить")}
		</QuestionnairePrimitive.Skip>
	);
}

/** «Далее»: hidden on the last item, where «Отправить» takes its place. */
function QuestionnaireNext({
	children,
	className,
	size = "default",
	variant = "default",
	...props
}: QuestionnaireNextProps) {
	return (
		<QuestionnairePrimitive.Next
			data-slot="questionnaire-next"
			data-size={size}
			data-variant={variant}
			className={cn(buttonVariants({size, variant}), styles.navigation, className)}
			{...props}
		>
			{children ?? uiText("Далее")}
		</QuestionnairePrimitive.Next>
	);
}

/** «Отправить»: a `type="submit"` button shown on the last item. */
function QuestionnaireSubmit({
	children,
	className,
	size = "default",
	variant = "default",
	...props
}: QuestionnaireSubmitProps) {
	return (
		<QuestionnairePrimitive.Submit
			data-slot="questionnaire-submit"
			data-size={size}
			data-variant={variant}
			className={cn(buttonVariants({size, variant}), styles.navigation, className)}
			{...props}
		>
			{children ?? uiText("Отправить")}
		</QuestionnairePrimitive.Submit>
	);
}

export {
	Questionnaire,
	QuestionnaireActions,
	QuestionnaireChoice,
	QuestionnaireChoiceDescription,
	QuestionnaireChoices,
	QuestionnaireDescription,
	QuestionnaireError,
	QuestionnaireInput,
	QuestionnaireItem,
	QuestionnaireNext,
	QuestionnairePrevious,
	QuestionnaireProgress,
	QuestionnaireSkip,
	QuestionnaireSubmit,
	QuestionnaireTitle,
};

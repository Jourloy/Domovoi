/*
 * No "use client": thin wrappers over the Base UI parts (client components themselves), no hooks of our own, so the
 * accordion stays importable from Server Components. The chevron is a plain SVG that CSS turns around.
 */
import {Accordion as AccordionPrimitive} from "@base-ui/react/accordion";
import {cn} from "../../utils";
import {ChevronDownIcon} from "../../ui-icons";
import {mergeClassName} from "../_internal";
import styles from "./accordion.module.css";

// `any` is the default of Base UI's own `Root.Props`: with `unknown` an untyped handler (`onValueChange={value => …}`)
// would get `{}[]` and stop compiling where shadcn's accordion accepts it. `Value` is still inferred from `value` or
// `defaultValue` when they are given.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AccordionProps<Value = any> = AccordionPrimitive.Root.Props<Value>;
export type AccordionItemProps = AccordionPrimitive.Item.Props;
export type AccordionTriggerProps = AccordionPrimitive.Trigger.Props;
/**
 * `className` of the content goes to the inner box that carries the padding, as in shadcn, so a consumer class can
 * change the padding without breaking the height animation of the panel. It is a string: the inner box is not a
 * Base UI part and has no state to pass to a function.
 */
export type AccordionContentProps = Omit<AccordionPrimitive.Panel.Props, "className"> & {
	className?: string;
};

/**
 * A stack of headings that open and close their content. Closed by default; `defaultValue={["id"]}` opens an item,
 * `multiple` lets several stay open, `value` and `onValueChange` control it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Accordion<Value = any>({className, ...props}: AccordionProps<Value>) {
	return (
		<AccordionPrimitive.Root<Value>
			data-slot="accordion"
			className={mergeClassName(styles.root, className)}
			{...props}
		/>
	);
}

/** One heading and its content. `value` names the item; `disabled` makes it inert. */
function AccordionItem({className, ...props}: AccordionItemProps) {
	return (
		<AccordionPrimitive.Item
			data-slot="accordion-item"
			className={mergeClassName(styles.item, className)}
			{...props}
		/>
	);
}

/** The button inside an `<h3>`. The chevron is drawn by the component and turns around when the item is open. */
function AccordionTrigger({className, children, ...props}: AccordionTriggerProps) {
	return (
		<AccordionPrimitive.Header className={styles.header}>
			<AccordionPrimitive.Trigger
				data-slot="accordion-trigger"
				className={mergeClassName(styles.trigger, className)}
				{...props}
			>
				{children}
				<ChevronDownIcon data-slot="accordion-trigger-icon" className={styles.icon} />
			</AccordionPrimitive.Trigger>
		</AccordionPrimitive.Header>
	);
}

/** The panel. Its height follows `--accordion-panel-height`; the padding sits on the inner box. */
function AccordionContent({className, children, ...props}: AccordionContentProps) {
	return (
		<AccordionPrimitive.Panel data-slot="accordion-content" className={styles.panel} {...props}>
			<div className={cn(styles.content, className)}>{children}</div>
		</AccordionPrimitive.Panel>
	);
}

export {Accordion, AccordionItem, AccordionTrigger, AccordionContent};

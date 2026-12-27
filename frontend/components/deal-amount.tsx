"use client";

import {BanknoteIcon} from "lucide-react";
import {useId, useState, type FormEvent} from "react";
import {Button} from "@jourloy/00/cast/button";
import {SelectBox} from "@jourloy/00/cast/select";
import {FieldError} from "@jourloy/00/ui/field";
import {Input} from "@jourloy/00/ui/input";
import {Popover, PopoverContent, PopoverTrigger} from "@jourloy/00/ui/popover";
import type {Amount} from "@/lib/api";
import {currencies, formatAmount, parseAmount, usualCurrency} from "@/lib/deals";
import {language, t} from "@/lib/language";
import pickers from "./pickers.module.css";
import styles from "./deals.module.css";

const CURRENCY_KEY = "domovoi:deal-currency";

/** The one this person has chosen the last time. */
export function lastCurrency(): string {
	try {
		return localStorage.getItem(CURRENCY_KEY) ?? usualCurrency(language());
	} catch {
		return usualCurrency(language());
	}
}

export function rememberCurrency(currency: string) {
	try {
		localStorage.setItem(CURRENCY_KEY, currency);
	} catch {
		// Without the storage the usual one is offered again.
	}
}

export const amountHint = () => t("Enter a number, like 1500 or 1500.50.");

export function AmountFields({
	id,
	text,
	currency,
	invalid,
	autoFocus,
	onText,
	onCurrency,
}: {
	id: string;
	text: string;
	currency: string;
	invalid: boolean;
	autoFocus?: boolean;
	onText: (text: string) => void;
	onCurrency: (currency: string) => void;
}) {
	// An agent may have written down one that is not in the list.
	const codes = currencies.includes(currency) ? currencies : [currency, ...currencies];
	return (
		<div className={styles.amount}>
			<Input
				id={id}
				inputMode="decimal"
				autoComplete="off"
				value={text}
				maxLength={24}
				autoFocus={autoFocus}
				aria-label={t("Amount")}
				aria-invalid={invalid || undefined}
				onChange={event => onText(event.target.value)}
			/>
			<SelectBox aria-label={t("Currency")} value={currency} onChange={onCurrency} options={codes.map(code => ({value: code, label: code}))} />
		</div>
	);
}

/** What the deal is worth, on its page. */
export function AmountPicker({value, onChange}: {value: Amount | null; onChange: (amount: Amount | null) => void}) {
	const [open, setOpen] = useState(false);
	const text = value ? formatAmount(value) : t("Not set");
	const choose = (amount: Amount | null) => {
		setOpen(false);
		onChange(amount);
	};
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger render={<Button variant="ghost" size="sm" className={pickers.row} />} aria-label={`${t("Amount")}: ${text}`}>
				<BanknoteIcon aria-hidden="true" size={16} strokeWidth={1.5} />
				<span className={pickers.text}>{text}</span>
			</PopoverTrigger>
			<PopoverContent align="start" aria-label={t("Amount")}>
				<AmountForm value={value} onSave={choose} />
			</PopoverContent>
		</Popover>
	);
}

function AmountForm({value, onSave}: {value: Amount | null; onSave: (amount: Amount | null) => void}) {
	const id = useId();
	const [text, setText] = useState(value ? String(value.value) : "");
	const [currency, setCurrency] = useState(() => value?.currency ?? lastCurrency());
	const [wrong, setWrong] = useState(false);
	const save = (event: FormEvent) => {
		event.preventDefault();
		const number = parseAmount(text);
		if (number === null) {
			setWrong(true);
			return;
		}
		rememberCurrency(currency);
		onSave({value: number, currency});
	};
	return (
		<form onSubmit={save} className={styles.amountForm} noValidate>
			<AmountFields
				id={id}
				text={text}
				currency={currency}
				invalid={wrong}
				autoFocus
				onText={next => {
					setText(next);
					setWrong(false);
				}}
				onCurrency={setCurrency}
			/>
			{wrong ? <FieldError>{amountHint()}</FieldError> : null}
			<div className={styles.actions}>
				<Button type="submit" size="sm">{t("Save")}</Button>
				{value ? (
					<Button type="button" variant="outline" size="sm" onClick={() => onSave(null)}>
						{t("Remove the amount")}
					</Button>
				) : null}
			</div>
		</form>
	);
}

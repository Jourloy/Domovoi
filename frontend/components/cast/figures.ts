import {atmosphereCastProps} from "@jourloy/00/components/AtmosphereCast";

/* The figures the pages are made of (00.md §20.17). */

/** A calm window: a list, a panel, a card. */
export const sheet = atmosphereCastProps("paper", {radius: 12});

/** A calm window that is a button: it takes the colour under the pointer. */
export const card = atmosphereCastProps("paper", {radius: 12, hover: "foil"});

/** What waits for a person: the main thing on the page. */
export const main = atmosphereCastProps("foil", {radius: 12});

/** The chosen one inside a window. With a name the colour glides from the last one to the next. */
export const picked = (is: unknown, name?: string) => atmosphereCastProps(Boolean(is) && "foil", {name, plain: true, radius: 8});

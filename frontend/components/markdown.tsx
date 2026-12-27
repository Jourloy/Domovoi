"use client";

import {createContext, useContext, type ReactNode} from "react";
import ReactMarkdown, {defaultUrlTransform, type Components} from "react-markdown";
import remarkGfm from "remark-gfm";
import {remarkMentions} from "@/lib/mentions";
import {remarkTimecodes} from "@/lib/videos";
import {ATTACHMENT, AttachmentView} from "./attachments";
import styles from "./markdown.module.css";

/** On a video's page "v2 0:07" in a text opens that second of version 2. */
export const TimecodeContext = createContext<((version: number, seconds: number) => void) | null>(null);

function Timecode({value, children}: {value: string; children?: ReactNode}) {
	const openTimecode = useContext(TimecodeContext);
	const [version, seconds] = value.split(":").map(Number);
	return (
		<button type="button" className={styles.timecode} onClick={() => openTimecode?.(version, seconds)}>
			{children}
		</button>
	);
}

// One object for all renders: new functions would be new components, and a video that plays would start over.
const components: Components = {
	a: ({href, children}) =>
		href?.startsWith(ATTACHMENT) ? (
			<AttachmentView id={href.slice(ATTACHMENT.length)} caption={children} />
		) : (
			<a href={href} target="_blank" rel="noopener noreferrer nofollow">
				{children}
			</a>
		),
	img: ({src, alt = ""}) =>
		typeof src === "string" && src.startsWith(ATTACHMENT) ? (
			<AttachmentView id={src.slice(ATTACHMENT.length)} caption={alt} />
		) : (
			// eslint-disable-next-line @next/next/no-img-element -- a picture from any site
			<img src={src} alt={alt} />
		),
	// Only timecodes become buttons: raw HTML is skipped.
	button: ({value, children}) => <Timecode value={String(value)}>{children}</Timecode>,
	h1: ({children}) => <h4>{children}</h4>,
	h2: ({children}) => <h4>{children}</h4>,
	h3: ({children}) => <h4>{children}</h4>,
};

/** An article is a page of its own: its headings keep their levels, under the title. */
const ofArticle: Components = {...components, h1: undefined, h2: ({children}) => <h3>{children}</h3>, h3: ({children}) => <h4>{children}</h4>};

/** Markdown of issues and comments: GitHub flavour, raw HTML is shown as text, links open aside. */
export function Markdown({
	text,
	tone = "ui",
	mentions = [],
}: {
	text: string;
	tone?: "ui" | "reply" | "article";
	/** Names to highlight where the text calls them with "@". */
	mentions?: string[];
}) {
	const openTimecode = useContext(TimecodeContext);
	return (
		<div className={`${styles.markdown} ${tone === "ui" ? "" : styles[tone]}`}>
			<ReactMarkdown
				remarkPlugins={[remarkGfm, remarkMentions(mentions), ...(openTimecode ? [remarkTimecodes] : [])]}
				skipHtml
				urlTransform={url => (url.startsWith(ATTACHMENT) ? url : defaultUrlTransform(url))}
				components={tone === "article" ? ofArticle : components}
			>
				{text}
			</ReactMarkdown>
		</div>
	);
}

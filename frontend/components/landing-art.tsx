import {useState} from "react";
import {AtmosphereSticker} from "@jourloy/00/components/AtmosphereShift";
import {Cells, closed, ghost, marks, open} from "./agent-mark";
import styles from "./folder.module.css";

export function Lettering() {
	return (
		<svg viewBox="0 0 355 128" fill="none" aria-hidden="true">
			<g
				stroke="currentColor"
				strokeWidth="7.3"
				strokeLinecap="round"
				strokeLinejoin="round"
				transform="translate(14 0) skewX(-10)"
			>
				<path
					pathLength="1"
					style={{transitionDelay: "472ms", transitionDuration: "95ms"}}
					d="M7 58Q24 57 47 53M28 34L29 78"
				/>
				<path
					pathLength="1"
					style={{transitionDelay: "567ms", transitionDuration: "132ms"}}
					d="M96 46C89 31 60 58 64 76C69 85 82 66 99 40C91 76 94 86 109 67"
				/>
				<path
					pathLength="1"
					style={{transitionDelay: "699ms", transitionDuration: "166ms"}}
					d="M143 44C130 28 104 64 111 74C116 83 136 55 145 39C142 63 141 116 122 118C102 118 125 89 159 65"
				/>
				<path
					pathLength="1"
					style={{transitionDelay: "865ms", transitionDuration: "199ms"}}
					d="M159 62C180 60 192 36 177 39C158 42 143 87 177 75Q188 71 198 57L202 40L195 73Q217 28 225 41C230 48 213 93 242 64"
				/>
				<path
					pathLength="1"
					style={{transitionDelay: "1064ms", transitionDuration: "90ms"}}
					d="M259 12Q235 93 257 73L273 57M231 45L279 34"
				/>
				<path
					pathLength="1"
					style={{transitionDelay: "1154ms", transitionDuration: "91ms"}}
					d="M305 36C296 27 267 49 281 57C311 69 281 83 267 76Q262 74 273 69"
				/>
				<path
					pathLength="1"
					style={{transitionDelay: "1245ms", transitionDuration: "81ms"}}
					d="M338 13L329 59M326 77L325 79"
					strokeWidth="9"
				/>
			</g>
			<path d="M153 98Q221 79 350 93L314 95L332 98Q254 89 153 103Z" fill="currentColor" />
		</svg>
	);
}

export function FlipThrough() {
	return (
		<svg viewBox="0 0 359 84" fill="none" aria-hidden="true">
			<title>Flip through!</title>
			<g stroke="currentColor" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" transform="translate(12 0) skewX(-12)">
				<path d="M1 19Q19 9 47 10M20 16Q17 34 15 57M5 37L34 31" />
				<path d="M35 44C50 32 62 6 52 8C44 9 29 79 59 39L62 28C55 60 60 61 80 36M65 15L66 13" />
				<path d="M82 29L77 77M81 43C105 0 111 56 86 54Q98 55 111 43" />
				<path d="M141 12Q124 80 153 40M120 33L154 27" />
				<path d="M153 41Q166 24 166 9Q159 7 152 55C172 16 178 23 173 43S185 52 195 31Q196 22 190 27Q187 32 196 34L209 28Q201 45 207 49" />
				<path d="M227 28C209 19 202 60 218 53C231 47 235 13 220 31Q221 43 242 30C231 72 249 53 260 28C253 59 260 55 271 41" />
				<path d="M292 30C283 15 259 55 272 54Q280 55 294 27C290 50 293 77 277 78C263 77 288 54 304 42" />
				<path d="M304 42Q314 27 314 8Q306 15 302 54C321 14 326 27 322 42Q319 56 329 49M344 10L340 39M338 52L338 54" />
			</g>
		</svg>
	);
}

export function PickOne() {
	return (
		<svg viewBox="0 0 232 78" fill="none" aria-hidden="true">
			<title>Pick one!</title>
			<g stroke="currentColor" strokeWidth="5.6" strokeLinecap="round" strokeLinejoin="round" transform="translate(12 0) skewX(-11)">
				<path d="M19 18Q15 41 13 61M1 27C16 5 57 3 45 24Q37 37 19 38" />
				<path d="M50 29Q39 77 64 40M53 15L54 13M81 32C79 18 53 47 66 54Q76 59 91 38" />
				<path d="M90 37Q104 22 101 6Q94 7 88 56M113 26Q105 35 92 41Q102 61 116 48" />
				<path d="M149 31C132 15 119 64 141 55C157 48 151 15 141 33Q139 42 163 30L158 55C178 18 183 23 179 43Q174 65 195 43" />
				<path d="M193 44C207 40 214 24 204 27C191 31 186 69 213 49M222 10L219 41M217 54L216 57" />
			</g>
			<path fill="currentColor" d="M113 72Q156 60 223 65L193 66L211 68Q165 65 113 76Z" />
		</svg>
	);
}

const whites = open.map(row => row.replaceAll("k", "w"));
const pupils = open.map(row => row.replaceAll("w", "."));

export function AgentSticker({mark, onClick}: {mark: keyof typeof marks; onClick: () => void}) {
	const colors = marks[mark];
	return (
		<AtmosphereSticker
			className={styles.peel}
			aria-label="Switch agent and issue"
			title="Switch agent"
			onClick={onClick}
		>
			<span key={mark}>
				<svg viewBox="0 0 140 140" className={styles.trim}>
					<path
						d="M19 43L29 42L31 29L42 27L45 17L59 15L61 9L82 9L84 16L100 19L101 28L110 30L111 41L121 43L121 61L128 62L128 117L119 118L117 130L91 130L89 124L79 122L77 116L63 116L61 123L51 125L49 130L23 130L21 119L12 118L12 63L19 61Z"
						strokeLinejoin="round"
						stroke="currentColor"
						strokeWidth="4"
						fill="white"
					/>
				</svg>

				<svg
					aria-hidden="true"
					shapeRendering="crispEdges"
					viewBox="5 3 22 24"
					className={styles.sprite}
				>
					<Cells rows={ghost} colors={colors} y={4} />
					<g className={styles.eyes}>
						<Cells rows={whites} colors={colors} x={9} y={12} />
						<g className={styles.pupils}>
							<Cells rows={pupils} colors={colors} x={9} y={12} />
						</g>
					</g>
					<g className={styles.closed}>
						<Cells rows={closed} colors={colors} x={9} y={14} />
					</g>
				</svg>
				<svg viewBox="0 0 56 44" className={styles.spark}>
					<path
						d="M6 35L4 5M20 34L35 7M32 41L53 32"
						stroke="currentColor"
						fill="none"
						strokeWidth="5"
					/>
				</svg>
			</span>
		</AtmosphereSticker>
	);
}

export function SmileSticker() {
	const [wink, setWink] = useState(false);
	return (
		<AtmosphereSticker
			className={wink ? styles.smile + " " + styles.winking : styles.smile}
			aria-label="Make the sticker wink"
			title="Wink!"
			onClick={() => setWink(!wink)}
			onAnimationEnd={() => setWink(false)}
		>
			<svg aria-hidden="true" className={styles.sun} viewBox="0 0 160 160">
				<path
					d="M81 5L94 24L112 12L115 34L138 32L132 55L154 63L137 80L154 97L132 105L138 128L115 126L112 148L94 136L81 155L67 136L48 148L45 126L22 128L28 105L6 97L23 80L6 63L28 55L22 32L45 34L48 12L67 24Z"
					fill="var(--dom-yellow)"
					stroke="currentColor"
					strokeLinejoin="round"
					strokeWidth="4"
				/>
				<path d="M61 57Q57 77 65 73Q71 71 67 56Z" stroke="currentColor" strokeWidth="4" />
				<path
					className={styles.eyelid}
					d="M93 55Q88 74 97 72Q102 72 99 54Z"
					stroke="currentColor"
					strokeWidth="4"
				/>
				<path
					d="M47 88C52 116 101 126 114 84M42 89L54 84M107 83L119 87"
					fill="none"
					stroke="currentColor"
					strokeLinecap="round"
					strokeWidth="5"
				/>
				<path
					className={styles.wink}
					d="M88 68Q96 60 104 66"
					stroke="currentColor"
					fill="none"
					strokeLinecap="round"
					strokeWidth="5"
				/>
			</svg>
		</AtmosphereSticker>
	);
}

/**
 * Text to base64, for decorative «code» (the vertical strip along the edge of a hero, a column of encoded captions). The text is UTF-8, so a
 * Russian phrase becomes a real base64 string. `TextEncoder` and `btoa` exist on the server and in the browser, so no `Buffer` is needed and
 * the string is the same on both sides (the page stays deterministic and hydrates without a mismatch).
 */
export function atmosphereBase64(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

/** Base64 of a phrase without the `=` padding, repeated `times`: a long run that does not show a seam where the copies meet. */
export function atmosphereBase64Run(phrase: string, times: number): string {
	return atmosphereBase64(phrase).replace(/=+$/, "").repeat(Math.max(1, Math.floor(times)));
}
